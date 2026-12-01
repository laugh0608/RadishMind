package httpapi

import (
	"bytes"
	"fmt"
	"testing"
	"time"

	artifact "radishmind.local/services/platform/internal/developmentartifact"
	control "radishmind.local/services/platform/internal/developmentcontrol"
)

func checkTaskEventPages(t *testing.T, f *taskWebFixture, path string) []byte {
	t.Helper()
	first := f.call("GET", path+"?limit=2", "", 200)
	if repeated := f.call("GET", path+"?after_sequence=0&limit=2", "", 200); !bytes.Equal(first, repeated) {
		t.Fatal("same cursor changed the event page")
	}
	page := taskWebJSON[control.EventPage](t, first)
	if !page.HasMore || page.NextSequence != 2 || len(page.Events) != 2 || page.Events[0].Sequence != 1 || page.Events[1].Sequence != 2 {
		t.Fatal(page)
	}
	for _, query := range []string{"after_sequence=1&after_sequence=1", "after_sequence=-1", "after_sequence=01", "after_sequence=201", "limit=51"} {
		f.call("GET", path+"?"+query, "", 400)
	}
	end := taskWebJSON[control.EventPage](t, f.call("GET", path+"?after_sequence=2&limit=50", "", 200))
	if end.HasMore || len(end.Events) == 0 || end.NextSequence != 2+len(end.Events) || end.Version != page.Version {
		t.Fatal(end)
	}
	for i, event := range end.Events {
		if event.Sequence != int64(i+3) || event.AttemptID != page.Events[0].AttemptID {
			t.Fatal(event)
		}
	}
	tail := taskWebJSON[control.EventPage](t, f.call("GET", fmt.Sprintf("%s?after_sequence=%d", path, end.NextSequence), "", 200))
	if tail.Events == nil || len(tail.Events) != 0 || tail.HasMore || tail.NextSequence != end.NextSequence || tail.Version != end.Version {
		t.Fatal(tail)
	}
	f.call("GET", fmt.Sprintf("%s?after_sequence=%d", path, end.NextSequence+1), "", 400)
	return first
}

func checkTaskReviewHTTP(t *testing.T, f *taskWebFixture, taskPath, attemptPath, attemptID string) (artifact.Record, string) {
	t.Helper()
	previewPath, savePath := attemptPath+"/artifact-preview", attemptPath+"/artifacts"
	saveBody := func(digest string) string {
		return fmt.Sprintf(`{"request_id":"save_review","expected_digest":%q}`, digest)
	}
	missing := taskWebJSON[errorDocument](t, f.call("GET", previewPath, "", 503))
	if missing.Error.Code != artifact.ErrUnavailable.Error() {
		t.Fatal(missing)
	}
	f.call("POST", savePath, saveBody(fixedTaskBaseline), 503)
	scope := artifact.Scope{TenantRef: f.actor.TenantRef, WorkspaceID: f.actor.WorkspaceID, AccountID: f.user, ApplicationID: f.app}
	id := control.Identity{TenantRef: scope.TenantRef, WorkspaceID: scope.WorkspaceID, AccountID: scope.AccountID}
	attempt, err := f.s.developmentTaskRuntime.Read(t.Context(), id, attemptID)
	if err != nil {
		t.Fatal(err)
	}
	in := developmentArtifactInput(t, scope)
	in.Origin = attempt.Control.Delegation().Scope
	in.Plan = attempt.Binding.Plan
	seed, err := artifact.Build(in)
	if err != nil {
		t.Fatal(err)
	}
	stamp := in.SnapshotAt.Format(time.RFC3339Nano)
	in.Tests = []artifact.Test{{RequestID: "test_review", CandidateDigest: seed.CandidateDigest, Profile: "go_test_v1", Argv: []string{"/usr/local/go/bin/go", "test", "-json", "-count=1", "./..."}, ImageDigest: fixedTaskGoImage, RunnerDigest: fixedTaskExecutor, StartedAt: stamp, FinishedAt: stamp, ExitKnown: true}}
	expired := in
	expired.SourceCreatedAt = in.SnapshotAt.Add(-artifact.TemporaryLifetime)
	f.s.taskArtifactSource = artifactSourceFixture{expired}
	for _, result := range [][]byte{f.call("GET", previewPath, "", 410), f.call("POST", savePath, saveBody(fixedTaskBaseline), 410)} {
		if doc := taskWebJSON[errorDocument](t, result); doc.Error.Code != artifact.ErrExpired.Error() {
			t.Fatal(doc)
		}
	}
	f.s.taskArtifactSource = artifactSourceFixture{in}
	initial := f.call("GET", previewPath, "", 200)
	preview := taskWebJSON[developmentArtifactPreview](t, initial)
	if preview.Bundle.Origin != in.Origin || preview.Digest != preview.Bundle.Digest || preview.VerificationState != "command_passed" || preview.ExpiresAtMS != in.SourceCreatedAt.Add(artifact.TemporaryLifetime).UnixMilli() {
		t.Fatal("preview did not bind the actual candidate and evidence")
	}
	if repeated := f.call("GET", previewPath, "", 200); !bytes.Equal(initial, repeated) {
		t.Fatal("preview renewed the source or changed its digest")
	}
	detail := taskWebJSON[developmentTaskDetail](t, f.call("GET", taskPath, "", 200))
	if !detail.Eligibility["preview_artifact"].Allowed || !detail.Eligibility["save_artifact"].Allowed {
		t.Fatal(detail.Eligibility)
	}
	f.call("POST", savePath, `{"request_id":"save_review","expected_digest":null}`, 400)
	req := f.request("POST", savePath, saveBody(preview.Digest))
	req.Header.Del(localIdentityCSRFHeader)
	f.serve(req, 403)
	for i := range in.Files {
		if in.Files[i].Path == "list.go" {
			in.Files[i].Candidate += "\n// Changed after review.\n"
		}
	}
	f.s.taskArtifactSource = artifactSourceFixture{in}
	if conflict := taskWebJSON[errorDocument](t, f.call("POST", savePath, saveBody(preview.Digest), 409)); conflict.Error.Code != artifact.ErrConflict.Error() {
		t.Fatal(conflict)
	}
	f.call("GET", "development-requests/save_review", "", 404)
	updated := taskWebJSON[developmentArtifactPreview](t, f.call("GET", previewPath, "", 200))
	if updated.Digest == preview.Digest || updated.VerificationState != "stale" || updated.ExpiresAtMS != preview.ExpiresAtMS {
		t.Fatal("changed candidate reused the earlier evidence or deadline")
	}
	body := saveBody(updated.Digest)
	savedJSON := f.call("POST", savePath, body, 200)
	saved := taskWebJSON[artifact.Record](t, savedJSON)
	receipt := taskWebJSON[control.TaskReceipt](t, f.call("GET", "development-requests/save_review", "", 200))
	if saved.Bundle.Digest != updated.Digest || receipt.Operation != control.TaskSaveArtifact || receipt.ArtifactID != saved.ArtifactID || receipt.AttemptID != attemptID {
		t.Fatal("saved artifact does not match its receipt", receipt)
	}
	f.s.taskArtifactSource = artifactSourceFixture{expired}
	if repeated := f.call("POST", savePath, body, 200); !bytes.Equal(savedJSON, repeated) {
		t.Fatal("same request did not return the saved artifact after expiry")
	}
	f.call("POST", savePath, saveBody(preview.Digest), 409)
	return saved, body
}
