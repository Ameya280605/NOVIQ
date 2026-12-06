# NOVIQ frontend

The frontend is a React, TypeScript, and Vite application that uses the existing
FastAPI endpoints. It does not replace backend functionality.

## Local development

Use Node.js 22 or newer and start the NOVIQ backend first. Copy `.env.example`
to `.env.local` and adjust `NOVIQ_API_PROXY_TARGET` if FastAPI is not running at
`http://127.0.0.1:8000`.

From this directory:

```powershell
npm install
npm run dev
```

Vite serves the frontend and proxies `/api/*` to FastAPI, removing the `/api`
prefix. To point the browser directly at another API base URL, set
`VITE_API_BASE_URL`; a production host should normally provide a same-origin
reverse proxy for `/api`.

## Checks

```powershell
npm test
npm run lint
npm run build
```

Document uploads use the backend's presigned object-storage flow. The storage
bucket must permit browser uploads from the frontend origin through its CORS
configuration. The assistant continues to use the provider configured by the
backend; Gemini credentials are not stored or used by the frontend.
