import adapterCloudflare from '@sveltejs/adapter-cloudflare';
import adapterNode from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const isCloudflare = Boolean(process.env.CF_PAGES || process.env.CLOUDFLARE);
const selectedAdapter = isCloudflare ? adapterCloudflare() : adapterNode();

function safeSvelteKitFetcher(): Plugin {
	return {
		name: 'safe-sveltekit-fetcher',
		enforce: 'pre',
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				if (req.url?.includes('@sveltejs/kit/src/runtime/client/fetcher.js')) {
					res.setHeader('Cache-Control', 'no-store');
				}
				next();
			});
		},
		transform(code, id) {
			const cleanId = id.split('?')[0].replace(/\\/g, '/');
			if (!cleanId.endsWith('@sveltejs/kit/src/runtime/client/fetcher.js')) {
				return null;
			}
			const patched = code.replace(
				/\bwindow\.fetch\s*=\s*\(input,\s*init\)\s*=>\s*\{[\s\S]*?return native_fetch\(input,\s*init\);\s*\};/g,
				(match) => `try {\n${match}\n} catch (_) {}`
			);
			return patched !== code ? { code: patched, map: null } : null;
		}
	};
}

export default defineConfig({
	server: {
		host: '0.0.0.0',
		port: 3000,
		allowedHosts: true
	},
	optimizeDeps: {
		include: ['hls.js']
	},
	plugins: [
		safeSvelteKitFetcher(),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: selectedAdapter
		})
	]
});
