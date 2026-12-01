package developmentcontrol

import "context"

type EventPage struct {
	Events       []Event `json:"events"`
	NextSequence int     `json:"next_sequence"`
	HasMore      bool    `json:"has_more"`
	Version      int64   `json:"record_version"`
}

func pageAttemptEvents(record *Record, after, limit int) (EventPage, error) {
	events := record.Control.Events()
	if after < 0 || after > len(events) || limit < 1 || limit > 50 {
		return EventPage{}, ErrContext
	}
	end := min(after+limit, len(events))
	return EventPage{Events: events[after:end], NextSequence: end, HasMore: end < len(events), Version: record.Version}, nil
}

func (m *TaskMetadata) AttemptEvents(ctx context.Context, s TaskScope, task, attempt string, after, limit int) (EventPage, error) {
	record, err := m.readAttempt(ctx, s, task, attempt)
	if err != nil {
		return EventPage{}, err
	}
	page, err := pageAttemptEvents(record, after, limit)
	if err != nil {
		return EventPage{}, ErrTaskInvalid
	}
	return page, nil
}
