package workbench

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// The source is inspected before the output directory exists. Cancel when
// the database driver checks its context during inspection of the copy.
type cancelDuringRestoreInspection struct {
	context.Context
	cancel      context.CancelFunc
	destination string
}

func (ctx cancelDuringRestoreInspection) Err() error {
	if _, err := os.Stat(ctx.destination); err == nil {
		ctx.cancel()
	}
	return ctx.Context.Err()
}

func TestInterruptedRestoreKeepsDatabaseUnpublished(t *testing.T) {
	cfg := loadedWorkbenchConfig(t)
	root := t.TempDir()
	backup := filepath.Join(root, "backup")
	if err := Backup(t.Context(), cfg, backup, "test-build"); err != nil {
		t.Fatal(err)
	}
	manifest, err := verifyBackup(t.Context(), backup)
	if err != nil {
		t.Fatal(err)
	}
	destination := filepath.Join(root, "interrupted")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	interrupted := cancelDuringRestoreInspection{Context: ctx, cancel: cancel, destination: destination}
	if _, err := Restore(interrupted, backup, destination); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected restore inspection to be interrupted, got %v", err)
	}
	dataDir := filepath.Join(destination, "data")
	if _, err := os.Stat(filepath.Join(dataDir, "radishmind.db")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("interrupted restore published its database: %v", err)
	}
	if checksum, err := fileChecksum(filepath.Join(dataDir, "radishmind.db.restoring")); err != nil || checksum != manifest.Files["radishmind.db"] {
		t.Fatalf("interrupted restore failed to retain the copied database: %v", err)
	}
	if _, err := Restore(t.Context(), backup, destination); !errors.Is(err, os.ErrExist) {
		t.Fatalf("expected retry to preserve the failed directory, got %v", err)
	}
	recovered := filepath.Join(root, "recovered")
	if _, err := Restore(t.Context(), backup, recovered); err != nil {
		t.Fatal(err)
	}
	if _, err := Inspect(t.Context(), filepath.Join(recovered, "data", "radishmind.db"), false); err != nil {
		t.Fatal(err)
	}
}
