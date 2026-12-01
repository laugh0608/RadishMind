package developmentsandbox

import (
	"context"
	"sync"
	"time"

	artifact "radishmind.local/services/platform/internal/developmentartifact"
	control "radishmind.local/services/platform/internal/developmentcontrol"
)

// TaskDelivery retains the original sandbox handles for this workbench process.
// A restart never reconstructs a snapshot from a retained working directory.
type TaskDelivery struct {
	runtime *control.Runtime
	mu      sync.Mutex
	entries map[taskDeliveryKey]taskDeliveryEntry
}

type taskDeliveryKey struct {
	scope   artifact.Scope
	attempt string
}

type taskDeliveryEntry struct {
	source    *DeliverySource
	expiresAt time.Time
}

func NewTaskDelivery(runtime *control.Runtime) *TaskDelivery {
	return &TaskDelivery{runtime: runtime, entries: make(map[taskDeliveryKey]taskDeliveryEntry)}
}

func (d *TaskDelivery) retain(owner control.TaskResourceOwner, session *Session) error {
	source, err := NewDeliverySource(d.runtime, session, owner.Scope.Identity)
	if err != nil {
		return err
	}
	scope := artifact.Scope{TenantRef: owner.Scope.TenantRef, WorkspaceID: owner.Scope.WorkspaceID, AccountID: owner.Scope.AccountID, ApplicationID: owner.Scope.ApplicationID}
	key := taskDeliveryKey{scope, owner.Sandbox.AttemptID}
	d.mu.Lock()
	defer d.mu.Unlock()
	if _, exists := d.entries[key]; exists {
		return artifact.ErrConflict
	}
	// Drop expired sandbox handles and their in-memory test logs without touching
	// retained files. Keep the original expiry so later reads still report it.
	now := time.Now()
	for key, entry := range d.entries {
		if entry.source != nil && !now.Before(entry.expiresAt) {
			entry.source = nil
			d.entries[key] = entry
		}
	}
	d.entries[key] = taskDeliveryEntry{source, session.artifactCreatedAt.Add(artifact.TemporaryLifetime)}
	return nil
}

func (d *TaskDelivery) Snapshot(ctx context.Context, scope artifact.Scope, attempt string) (artifact.Input, error) {
	d.mu.Lock()
	key := taskDeliveryKey{scope, attempt}
	entry, exists := d.entries[key]
	if exists && (entry.source == nil || !time.Now().Before(entry.expiresAt)) {
		entry.source = nil
		d.entries[key] = entry
		d.mu.Unlock()
		return artifact.Input{}, artifact.ErrExpired
	}
	d.mu.Unlock()
	if !exists {
		return artifact.Input{}, artifact.ErrUnavailable
	}
	return entry.source.Snapshot(ctx, scope, attempt)
}
