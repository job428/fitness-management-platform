import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './App';
import CustomerCheckInPage from './CustomerCheckInPage';
import ZktSimplePage from './ZktSimplePage';
import SunmiTestPage from './SunmiTestPage';
import './index.css';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string; componentStack: string }
> {
  state = { hasError: false, error: '', componentStack: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message || 'Unknown render error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({ componentStack: info.componentStack || '' });
    // Keep the browser console noisy for local debugging.
    console.error('AppErrorBoundary', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', background: '#020617', color: '#e2e8f0', padding: '32px', fontFamily: 'system-ui, sans-serif', whiteSpace: 'pre-wrap' }}>
          <h1 style={{ fontSize: '24px', marginBottom: '12px' }}>แอปมีปัญหาระหว่างเริ่มทำงาน</h1>
          <p style={{ marginBottom: '12px' }}>ข้อความ error: {this.state.error}</p>
          {this.state.componentStack ? <pre style={{ marginBottom: '12px', color: '#93c5fd' }}>{this.state.componentStack}</pre> : null}
          <p>ลองรีเฟรชหน้าอีกครั้ง หรือส่งข้อความ error นี้มาให้กันยาได้เลยค่ะ</p>
        </div>
      );
    }

    return this.props.children;
  }
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Root element #root was not found');
}

const isCustomerCheckInPage = window.location.pathname === '/customer-checkin';
const isSunmiTestPage = window.location.pathname === '/sunmi-test';
const isZktTestPage =
  window.location.pathname === '/zkt-test' ||
  window.location.pathname === '/checkin/kiosk';

if (isCustomerCheckInPage) {
  ReactDOM.createRoot(root).render(<CustomerCheckInPage />);
} else if (isSunmiTestPage) {
  ReactDOM.createRoot(root).render(<SunmiTestPage />);
} else if (isZktTestPage) {
  ReactDOM.createRoot(root).render(<ZktSimplePage />);
} else {
  ReactDOM.createRoot(root).render(
    <AppErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AppErrorBoundary>,
  );
}
