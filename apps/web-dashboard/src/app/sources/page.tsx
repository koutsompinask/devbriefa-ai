'use client';

import { useEffect, useState } from 'react';

const API_BASE = process.env['NEXT_PUBLIC_API_BASE_URL'] ?? 'http://localhost:3001';

interface Source {
  id: string;
  name: string;
  type: string;
  url: string;
  categories: string[];
  trust_level: string;
  weight: number;
  enabled: boolean;
}

function typeBadgeClass(type: string): string {
  if (type === 'rss') return 'primary';
  if (type === 'api') return 'success';
  if (type === 'scrape') return 'warning';
  if (type === 'json') return 'info';
  return 'secondary';
}

function trustBadgeClass(trust: string): string {
  if (trust === 'high') return 'success';
  if (trust === 'medium') return 'warning';
  return 'danger';
}

export default function SourcesPage() {
  const [sources, setSources] = useState<Source[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_BASE}/api/sources`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Source[]>;
      })
      .then((data) => {
        setSources(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to fetch sources');
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return <div className="alert alert-danger">{error}</div>;
  }

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h1 className="h3 mb-0">Sources ({sources.length})</h1>
      </div>

      {sources.length === 0 ? (
        <div className="alert alert-info">
          No sources found. Run <code>pnpm db:seed</code> to populate the source registry.
        </div>
      ) : (
        <div className="table-responsive">
          <table className="table table-hover">
            <thead className="table-dark">
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Categories</th>
                <th>Trust</th>
                <th>Weight</th>
                <th>Enabled</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.id}>
                  <td>
                    <a href={source.url} target="_blank" rel="noopener noreferrer">
                      {source.name}
                    </a>
                  </td>
                  <td>
                    <span className={`badge bg-${typeBadgeClass(source.type)}`}>
                      {source.type}
                    </span>
                  </td>
                  <td className="small text-muted">
                    {Array.isArray(source.categories)
                      ? source.categories.join(', ')
                      : String(source.categories)}
                  </td>
                  <td>
                    <span className={`badge bg-${trustBadgeClass(source.trust_level)}`}>
                      {source.trust_level}
                    </span>
                  </td>
                  <td>{source.weight.toFixed(2)}</td>
                  <td>
                    {source.enabled ? (
                      <span className="badge bg-success">✓ enabled</span>
                    ) : (
                      <span className="badge bg-secondary">✗ disabled</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
