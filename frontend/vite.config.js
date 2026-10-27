import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
    plugins: [react()],
    server: {
        host: '127.0.0.1',
        port: 5173,
        allowedHosts: true,
        proxy: { '/api': 'http://127.0.0.1:4000' },
    },
    // Production build served over Tailscale Funnel for phone/external testing.
    // The dev server is too heavy (hundreds of module requests) over mobile data.
    preview: {
        host: '127.0.0.1',
        port: 4173,
        allowedHosts: true,
        proxy: { '/api': 'http://127.0.0.1:4000' },
    },
});
