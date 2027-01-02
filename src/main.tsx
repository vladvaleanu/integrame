import { Component, type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

/** Dacă un ecran se strică, jucătorul vede un mesaj și o cale de ieșire, nu un ecran gol. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="screen challenge">
        <header className="challenge-head">
          <h1>Ceva s-a stricat</h1>
          <p>Nu e vina ta. Reîncarcă pagina; dacă erai într-un duel, te întorci în el.</p>
        </header>
        <button className="primary-btn" onClick={() => location.reload()}>
          Reîncarcă
        </button>
        <button className="secondary-btn" onClick={() => location.assign('/')}>
          Acasă
        </button>
      </main>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
