package httpapi

import (
	"time"

	artifact "radishmind.local/services/platform/internal/developmentartifact"
	control "radishmind.local/services/platform/internal/developmentcontrol"
)

type developmentArtifactPreview struct {
	Bundle            artifact.Bundle `json:"bundle"`
	Digest            string          `json:"digest"`
	VerificationState string          `json:"verification_state"`
	ExpiresAtMS       int64           `json:"expires_at_ms"`
}

func (d developmentTaskRequest) taskArtifactService() (*artifact.Service, artifact.Scope, error) {
	s := d.host.server
	s.developmentMu.Lock()
	source := s.taskArtifactSource
	s.developmentMu.Unlock()
	return d.artifactService(source)
}

func (d developmentTaskRequest) previewArtifact() (any, error) {
	m, err := d.metadata()
	if err != nil {
		return nil, err
	}
	return d.readArtifactPreview(m, d.request.PathValue("task_id"), d.request.PathValue("attempt_id"))
}

func (d developmentTaskRequest) readArtifactPreview(m *control.TaskMetadata, task, attempt string) (developmentArtifactPreview, error) {
	if !d.access.eligibility(control.TaskReadArtifact).Allowed {
		return developmentArtifactPreview{}, control.ErrIneligible
	}
	ctx := d.request.Context()
	origin, phase, err := m.ArtifactOrigin(ctx, d.host.scope, task, attempt)
	if err != nil {
		return developmentArtifactPreview{}, err
	}
	service, scope, err := d.taskArtifactService()
	if err != nil {
		return developmentArtifactPreview{}, err
	}
	bundle, err := service.Preview(ctx, scope, attempt)
	if err != nil {
		return developmentArtifactPreview{}, err
	}
	if bundle.Origin != origin || bundle.AttemptState != phase {
		return developmentArtifactPreview{}, artifact.ErrConflict
	}
	expires, err := time.Parse(time.RFC3339Nano, bundle.ExpiresAt)
	if err != nil {
		return developmentArtifactPreview{}, artifact.ErrCorrupt
	}
	return developmentArtifactPreview{Bundle: bundle, Digest: bundle.Digest, VerificationState: bundle.VerificationState, ExpiresAtMS: expires.UnixMilli()}, nil
}

func (d developmentTaskRequest) saveArtifact() (any, error) {
	var in struct {
		Request string `json:"request_id"`
		Digest  string `json:"expected_digest"`
	}
	if err := d.executionInput(control.TaskSaveArtifact, &in, "request_id", "expected_digest"); err != nil {
		return nil, err
	}
	m, err := d.metadata()
	if err != nil {
		return nil, err
	}
	service, scope, err := d.taskArtifactService()
	if err != nil {
		return nil, err
	}
	ctx := d.request.Context()
	receipt, err := m.SaveArtifact(ctx, d.host.scope, d.request.PathValue("task_id"), d.request.PathValue("attempt_id"), in.Request, in.Digest, service)
	if err != nil {
		return nil, err
	}
	return service.Read(ctx, scope, receipt.ArtifactID)
}
