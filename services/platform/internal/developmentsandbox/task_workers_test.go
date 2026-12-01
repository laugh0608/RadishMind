//go:build darwin || linux

package developmentsandbox

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	artifact "radishmind.local/services/platform/internal/developmentartifact"
	control "radishmind.local/services/platform/internal/developmentcontrol"
)

// This executable models only the inventory/inspection/removal arguments. It
// never connects to Docker and keeps all state beneath the test directory.
const taskDockerFixture = `#!/bin/sh
set -eu
dir=${0%/*}
echo "$*" >> "$dir/commands"
case "$1 $2" in
  "info --format") cat "$dir/daemon";;
  "container ls")
    case "$6" in label=*) if [ -f "$dir/hide-label" ]; then exit 0; fi;; esac
    if [ -f "$dir/present" ]; then cat "$dir/id"; fi;;
  "container inspect") cat "$dir/inspection";;
  "container rm") test "$3" = "--force" && test "$4" = "$(cat "$dir/id")"; mv "$dir/present" "$dir/removed";;
  *) exit 1;;
esac
`

func TestTaskWorkerRetainsOriginalDeliverySource(t *testing.T) {
	cfg := fixture(t)
	root := filepath.Dir(cfg.Directory)
	if err := os.Chmod(root, 0700); err != nil {
		t.Fatal(err)
	}
	docker := filepath.Join(root, "docker-fixture")
	if err := os.WriteFile(docker, []byte(taskDockerFixture), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "daemon"), []byte("daemon-original-1234"), 0600); err != nil {
		t.Fatal(err)
	}
	messages := []control.NativeMessage{{Role: "system", Content: "Use only the approved development tool."}, {Role: "user", Content: "Repair the frozen list filter fixture."}}
	raw, err := json.Marshal(messages)
	if err != nil {
		t.Fatal(err)
	}
	cfg.Plan.InitialMessagesDigest = control.PayloadDigest(raw)
	id := control.Identity{TenantRef: "tenant_fixture", AccountID: cfg.Delegation.Scope.AccountID, WorkspaceID: cfg.Delegation.Scope.WorkspaceID}
	scope := artifact.Scope{TenantRef: id.TenantRef, AccountID: id.AccountID, WorkspaceID: id.WorkspaceID, ApplicationID: cfg.Plan.ApplicationID}
	db, err := jointDatabase(filepath.Join(root, "delivery.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	store, err := control.NewSQLiteStore(db.DB())
	if err != nil {
		t.Fatal(err)
	}
	backend := &jointBackend{}
	runtime, err := control.NewRuntime(store, &jointAuthority{scope: scope}, backend)
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	t.Cleanup(func() {
		if err := runtime.Close(context.Background()); err != nil {
			t.Error(err)
		}
	})
	preparation, err := runtime.Prepare(ctx, id, cfg.Plan)
	if err != nil {
		t.Fatal(err)
	}
	issued, err := runtime.Issue(ctx, id, cfg.Plan, "confirm_delivery", preparation.PlanDigest, preparation.Selection)
	if err != nil {
		t.Fatal(err)
	}
	d := issued.Delegation
	o := control.TaskResourceOwner{Scope: control.TaskScope{Identity: id, ApplicationID: scope.ApplicationID}, TaskID: d.Scope.TaskID, OwnerInstanceID: d.ExecutorInstanceID, Sandbox: control.SandboxBindingFor(d), SDKImageDigest: cfg.Image, GoImageDigest: cfg.Image, ExecutorDigest: cfg.RunnerDigest}
	p := control.TaskPlan{Revision: 1, TaskProfile: control.TaskProfile{AttemptPlan: cfg.Plan, SourceProfileID: cfg.Probe.ProbeID, SourceVersion: cfg.Probe.TaskID, ExecutionMode: "fixed_response_only", SDKImageDigest: cfg.Image, GoImageDigest: cfg.Image, ExecutorDigest: cfg.RunnerDigest}}
	delivery := NewTaskDelivery(runtime)
	workers := TaskWorkers{Directory: root, DockerPath: docker, GoImageDigest: cfg.Image, SDKImageDigest: cfg.Image, RunnerPath: cfg.RunnerPath, Source: cfg.Source, Probe: cfg.Probe, SDKPath: "/usr/bin/false", ChannelURL: "http://127.0.0.1:23456", Delivery: delivery}
	launch, cleanup, err := workers.Prepare(ctx, o, p, d)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := cleanup(); err != nil {
			t.Error(err)
		}
	}()
	if _, err := delivery.Snapshot(ctx, scope, d.Scope.AttemptID); err == nil {
		t.Fatal("an active sandbox returned a snapshot")
	}
	if result, err := runtime.RunWorker(ctx, id, issued, launch, nil); err == nil || !result.ProcessExited || backend.calls.Load() != 0 {
		t.Fatal("test worker did not stop in isolation", result, err)
	}
	in, err := delivery.Snapshot(ctx, scope, d.Scope.AttemptID)
	if err != nil || in.Origin != d.Scope || in.Scope != scope || len(in.Files) != 3 {
		t.Fatal("original closed sandbox not available", err)
	}
	if bundle, err := artifact.Build(in); err != nil || bundle.VerificationState != "missing" {
		t.Fatal("partial delivery claimed evidence", err)
	}
	other := scope
	other.ApplicationID = "application_other"
	if _, err := delivery.Snapshot(ctx, other, d.Scope.AttemptID); err != artifact.ErrUnavailable {
		t.Fatal("snapshot was accessible outside the original scope", err)
	}
	if _, err := NewTaskDelivery(runtime).Snapshot(ctx, scope, d.Scope.AttemptID); err != artifact.ErrUnavailable {
		t.Fatal("a fresh registry reconstructed an old source", err)
	}
	key := taskDeliveryKey{scope, d.Scope.AttemptID}
	entry := delivery.entries[key]
	entry.expiresAt = time.Now().Add(-time.Second)
	delivery.entries[key] = entry
	for range 2 {
		if _, err := delivery.Snapshot(ctx, scope, d.Scope.AttemptID); err != artifact.ErrExpired || delivery.entries[key].source != nil {
			t.Fatal("expired source retained a sandbox handle", err)
		}
	}
}

func TestTaskWorkerChecksOwnerDaemonAndContainerBeforeRemoval(t *testing.T) {
	cfg := fixture(t)
	root := t.TempDir()
	if err := os.Chmod(root, 0700); err != nil {
		t.Fatal(err)
	}
	put := func(name, body string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(root, name), []byte(body), 0700); err != nil {
			t.Fatal(err)
		}
	}
	put("docker-fixture", taskDockerFixture)
	put("daemon", "daemon-original-1234")
	d := cfg.Delegation
	d.Scope.RunID = d.Scope.TaskID
	raw, _ := json.Marshal([]control.NativeMessage{{Role: "system", Content: "Use only the approved development tool."}, {Role: "user", Content: "Repair the frozen list filter fixture."}})
	cfg.Plan.InitialMessagesDigest = control.PayloadDigest(raw)
	d.Scope.PlanDigest, _ = cfg.Plan.Digest()
	scope := control.TaskScope{Identity: control.Identity{TenantRef: "tenant_fixture", WorkspaceID: d.Scope.WorkspaceID, AccountID: d.Scope.AccountID}, ApplicationID: d.Scope.ApplicationID}
	o := control.TaskResourceOwner{Scope: scope, TaskID: d.Scope.TaskID, OwnerInstanceID: "owner_fixture", Sandbox: control.SandboxBindingFor(d), SDKImageDigest: cfg.Image, GoImageDigest: cfg.Image, ExecutorDigest: cfg.RunnerDigest}
	p := control.TaskPlan{Revision: 1, TaskProfile: control.TaskProfile{AttemptPlan: cfg.Plan, SourceProfileID: cfg.Probe.ProbeID, SourceVersion: cfg.Probe.TaskID, ExecutionMode: "fixed_response_only", SDKImageDigest: cfg.Image, GoImageDigest: cfg.Image, ExecutorDigest: cfg.RunnerDigest}}
	h := TaskWorkers{Directory: root, DockerPath: filepath.Join(root, "docker-fixture"), GoImageDigest: cfg.Image, SDKImageDigest: cfg.Image, RunnerPath: cfg.RunnerPath, Source: cfg.Source, Probe: cfg.Probe, SDKPath: "/usr/bin/false", ChannelURL: "http://127.0.0.1:23456"}
	launch, cleanup, err := h.Prepare(t.Context(), o, p, d)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := cleanup(); err != nil {
			t.Error(err)
		}
	})
	s := launch.Sandbox.(*Session)
	id := strings.Repeat("d", 64)
	put("id", id)
	put("present", "yes")
	name := "radishmind-code-" + s.ledger.SessionID + "-request_run"
	s.ledger.Resources = []resource{{RequestID: "request_run", Name: name, ContainerID: id, CandidateDigest: o.Sandbox.BaselineDigest, State: "dispatched"}}
	if err = s.save(); err != nil {
		t.Fatal(err)
	}
	inspection := map[string]any{"Id": id, "Name": "/" + name, "Image": cfg.Image, "Config": map[string]any{"Labels": map[string]string{ownerLabel: s.ledger.SessionID, attemptLabel: o.Sandbox.AttemptID}}}
	setInspect := func() {
		raw, err := json.Marshal([]any{inspection})
		if err != nil {
			t.Fatal(err)
		}
		put("inspection", string(raw))
	}
	setInspect()
	refuse := func(owner control.TaskResourceOwner) {
		t.Helper()
		if ok, err := h.RecoverCode(t.Context(), owner); err == nil || ok {
			t.Fatal("accepted wrong or missing ownership")
		}
		if _, err := os.Stat(filepath.Join(root, "present")); err != nil {
			t.Fatal("touched foreign resource", err)
		}
	}
	foreign := o
	foreign.OwnerInstanceID = "owner_elsewhere"
	refuse(foreign)
	foreign = o
	foreign.Scope.TenantRef = "tenant_elsewhere"
	refuse(foreign)
	foreign = o
	foreign.SDKImageDigest = control.PayloadDigest([]byte("other sdk"))
	refuse(foreign)
	put("daemon", "daemon-different-1234")
	refuse(o)
	put("daemon", "daemon-original-1234")
	inspection["Id"] = strings.Repeat("e", 64)
	setInspect()
	refuse(o)
	inspection["Id"] = id
	inspection["Image"] = control.PayloadDigest([]byte("foreign image"))
	setInspect()
	refuse(o)
	inspection["Image"] = cfg.Image
	setInspect()
	put("hide-label", "yes")
	refuse(o)
	if err := os.Remove(filepath.Join(root, "hide-label")); err != nil {
		t.Fatal(err)
	}
	old := s.ledger.Binding
	s.ledger.Binding.ExecutorInstanceID = "executor_other"
	if err = s.save(); err != nil {
		t.Fatal(err)
	}
	refuse(o)
	s.ledger.Binding = old
	if err = s.save(); err != nil {
		t.Fatal(err)
	}
	if ok, err := h.RecoverCode(t.Context(), o); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if ok, err := h.RecoverCode(context.Background(), o); err != nil || !ok {
		t.Fatal("repeat inspection", err)
	}
	if _, err = os.Stat(filepath.Join(root, "present")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("owned resource remained")
	}
	commands, err := os.ReadFile(filepath.Join(root, "commands"))
	if err != nil || strings.Count(string(commands), "container rm --force "+id) != 1 || strings.Contains(string(commands), "container start") {
		t.Fatal(string(commands), err)
	}
}
