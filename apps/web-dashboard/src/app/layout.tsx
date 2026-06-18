import 'bootstrap/dist/css/bootstrap.min.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'DevBrief AI — Dashboard',
  description: 'Internal admin dashboard for DevBrief AI workflow runs.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav className="navbar navbar-dark bg-dark px-4">
          <a className="navbar-brand fw-bold" href="/runs">
            DevBrief AI
          </a>
          <div className="d-flex gap-3">
            <a className="nav-link text-light" href="/runs">
              Runs
            </a>
            <a className="nav-link text-light" href="/sources">
              Sources
            </a>
          </div>
        </nav>
        <main className="container py-4">{children}</main>
      </body>
    </html>
  );
}
