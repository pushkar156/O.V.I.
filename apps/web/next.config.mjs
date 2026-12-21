/** @type {import('next').NextConfig} */
const nextConfig = {
    // Ensuring the dashboard can communicate with our FastAPI backend
    async rewrites() {
        return [
          {
            source: '/api/:path*',
            destination: 'http://127.0.0.1:' + (process.env.NEXT_PUBLIC_OVI_API_PORT || '8000') + '/api/:path*',
          },
        ];
    },
};

export default nextConfig;
