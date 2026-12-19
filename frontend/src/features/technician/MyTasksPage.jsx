import { useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  StatusTag,
} from '../../shared/ui.jsx';

const TONES = {
  pending: 'requested',
  scheduled: 'proposed',
  in_progress: 'progress',
  completed: 'approved',
  cancelled: 'draft',
};

const LABELS = {
  pending: 'Pending',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const STATUS_ORDER = { in_progress: 0, scheduled: 1, pending: 2, completed: 3, cancelled: 4 };

function sortForQueue(tasks) {
  return [...tasks].sort((left, right) => {
    const byStatus = (STATUS_ORDER[left.status] ?? 9) - (STATUS_ORDER[right.status] ?? 9);
    if (byStatus !== 0) {
      return byStatus;
    }
    const leftStart = left.assignment?.startAt
      ? new Date(left.assignment.startAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    const rightStart = right.assignment?.startAt
      ? new Date(right.assignment.startAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    return leftStart - rightStart;
  });
}

function formatWhen(value) {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function MyTasksPage() {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const { status, data, error: loadError, reload } = useResource(
    () => api.tasks.mine(),
    [],
  );

  const tasks = sortForQueue(data ?? []);

  const transition = async (task, next) => {
    setBusyId(task.id);
    setError(null);
    try {
      await api.tasks.transition(task.id, next);
      await reload();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Maintenance / My Tasks"
        title="My tasks"
        context="Tasks assigned to you in an approved schedule"
      />

      {error ? (
        <Alert tone="conflict" title="The task update was rejected">
          {error}
        </Alert>
      ) : null}

      <Card>
        {status === 'loading' ? <p className="loading-line">Loading assigned tasks…</p> : null}

        {status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load your tasks"
            action={
              <button type="button" className="link-button" onClick={reload}>
                Retry
              </button>
            }
          >
            {loadError?.message}
          </Alert>
        ) : null}

        {status === 'ready' ? (
          tasks.length === 0 ? (
            <EmptyState title="No tasks assigned">
              A manager approves schedules before tasks appear here.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'workOrder',
                  label: 'Work order',
                  render: (row) => <span className="u-mono">{row.workOrderId?.code ?? '—'}</span>,
                },
                {
                  key: 'task',
                  label: 'Task',
                  render: (row) => (
                    <Link
                      className="link-button"
                      to={`/work-orders/${row.workOrderId?.id ?? row.workOrderId}/tasks/${row.id}`}
                    >
                      <span className="u-mono">{row.code}</span> · {row.title}
                    </Link>
                  ),
                },
                {
                  key: 'window',
                  label: 'Scheduled',
                  render: (row) => {
                    if (!row.assignment) {
                      return '—';
                    }
                    const overdue =
                      row.assignment.endAt < new Date().toISOString() &&
                      !['completed', 'cancelled'].includes(row.status);
                    return (
                      <span className="queue-window">
                        {formatWhen(row.assignment.startAt)} → {formatWhen(row.assignment.endAt)}
                        {overdue ? <StatusTag tone="overdue">Overdue</StatusTag> : null}
                      </span>
                    );
                  },
                },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => (
                    <StatusTag tone={TONES[row.status] ?? 'requested'}>
                      {LABELS[row.status] ?? row.status}
                    </StatusTag>
                  ),
                },
                {
                  key: 'progress',
                  label: 'Progress',
                  align: 'right',
                  render: (row) => `${row.progressPercent ?? 0}%`,
                },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <span className="row-actions">
                      {['pending', 'scheduled'].includes(row.status) ? (
                        <button
                          type="button"
                          className="link-button"
                          disabled={busyId === row.id}
                          onClick={() => transition(row, 'in_progress')}
                        >
                          Start
                        </button>
                      ) : null}
                      {row.status === 'in_progress' ? (
                        <button
                          type="button"
                          className="link-button"
                          disabled={busyId === row.id}
                          onClick={() => transition(row, 'completed')}
                        >
                          Complete
                        </button>
                      ) : null}
                    </span>
                  ),
                },
              ]}
              rows={tasks}
            />
          )
        ) : null}
      </Card>
    </div>
  );
}
