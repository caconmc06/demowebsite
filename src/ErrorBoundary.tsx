import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MAILFORGE Studio failed to render', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <main
          role="alert"
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeContent: 'center',
            gap: 12,
            padding: 24,
            background: '#0b1120',
            color: '#e5edf7',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <h1 style={{ margin: 0 }}>MAILFORGE Studio could not load</h1>
          <p style={{ maxWidth: 560, margin: 0, color: '#94a3b8' }}>
            An unexpected error stopped the app from rendering. Reload the page to try again.
          </p>
          <pre style={{ maxWidth: 720, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
            {this.state.error.message}
          </pre>
          <button
            onClick={() => window.location.reload()}
            style={{ justifySelf: 'start', padding: '10px 14px', cursor: 'pointer' }}
          >
            Reload app
          </button>
        </main>
      )
    }

    return this.props.children
  }
}
