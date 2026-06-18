'use client';

import { useEffect, useState, useCallback } from 'react';

const API_BASE = process.env['NEXT_PUBLIC_API_BASE_URL'] ?? 'http://localhost:3001';

interface WorkflowRun {
  id: string;
  type: string;
  status: string;
  current_step: string | null;
  created_at: string;
  updated_at: string;
  _count?: { steps: number };
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

const TERMINAL_STATES = new Set([
  'READY_FOR_REVIEW',
  'WAITING_FOR_APPROVAL',
  'PUBLISHED',
  'FAILED',
  'CANCELLED',
]);

function statusBadgeClass(status: string): string {
  if (status === 'READY_FOR_REVIEW') return 'success';
  if (status === 'FAILED' || status === 'CANCELLED') return 'danger';
  if (status === 'CREATED') return 'secondary';
  return 'primary';
}

export default function RunsPage() {
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRuns = useCallback(async (page = pagination.page) => {
    try {
      const query = new URLSearchParams({
        page: String(page),
        pageSize: String(pagination.pageSize),
      });
      const res = await fetch(`${API_BASE}/api/runs?${query.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as PaginatedResponse<WorkflowRun>;
      setRuns(data.data);
      setPagination(data.pagination);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch runs');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [pagination.page, pagination.pageSize]);

  useEffect(() => {
    void fetchRuns();
  }, [fetchRuns]);

  function refreshRuns() {
    setRefreshing(true);
    void fetchRuns();
  }

  function goToPage(page: number) {
    setLoading(true);
    setPagination((current) => ({ ...current, page }));
  }

  async function triggerRun() {
    setTriggering(true);
    try {
      const res = await fetch(`${API_BASE}/api/runs/weekly-brief`, { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (pagination.page === 1) {
        await fetchRuns(1);
      } else {
        setPagination((current) => ({ ...current, page: 1 }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trigger run');
    } finally {
      setTriggering(false);
    }
  }

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h1 className="h3 mb-0">Workflow Runs</h1>
        <div className="d-flex gap-2">
          <button
            className="btn btn-outline-secondary"
            onClick={refreshRuns}
            disabled={refreshing || loading}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void triggerRun()}
            disabled={triggering}
          >
            {triggering ? 'Triggering...' : 'Trigger weekly run'}
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-center py-5">
          <div className="spinner-border" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
        </div>
      ) : runs.length === 0 ? (
        <div className="alert alert-info">
          No runs yet. Click &ldquo;Trigger weekly run&rdquo; to start one.
        </div>
      ) : (
        <div>
          <div className="table-responsive">
            <table className="table table-hover">
              <thead className="table-dark">
                <tr>
                  <th>ID</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Current Step</th>
                  <th>Steps</th>
                  <th>Created</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td>
                      <code className="small">{run.id.slice(0, 12)}…</code>
                    </td>
                    <td>{run.type}</td>
                    <td>
                      <span className={`badge bg-${statusBadgeClass(run.status)}`}>
                        {run.status}
                        {!TERMINAL_STATES.has(run.status) && (
                          <span
                            className="spinner-border spinner-border-sm ms-1"
                            role="status"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </td>
                    <td>{run.current_step ?? '—'}</td>
                    <td>{run._count?.steps ?? 0}</td>
                    <td className="text-muted small">
                      {new Date(run.created_at).toLocaleString()}
                    </td>
                    <td>
                      <a href={`/runs/${run.id}`} className="btn btn-sm btn-outline-secondary">
                        View
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="d-flex justify-content-between align-items-center">
            <span className="text-muted small">
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} runs)
            </span>
            <div className="btn-group" role="group" aria-label="Runs pagination">
              <button
                className="btn btn-outline-secondary"
                onClick={() => goToPage(pagination.page - 1)}
                disabled={pagination.page <= 1 || loading}
              >
                Previous
              </button>
              <button
                className="btn btn-outline-secondary"
                onClick={() => goToPage(pagination.page + 1)}
                disabled={pagination.page >= pagination.totalPages || loading}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
