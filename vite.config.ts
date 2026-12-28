import path from "path"
import { visualizer } from "rollup-plugin-visualizer"
import { defineConfig } from "vite"
import glsl from "vite-plugin-glsl"
import { nodePolyfills } from "vite-plugin-node-polyfills"
import wasm from 'vite-plugin-wasm'

// https://vite.dev/config/
export default defineConfig({
	plugins: [
		visualizer(),
		glsl(),
		nodePolyfills({
			include: ["events"],
			globals: {
				Buffer: false,
				global: true,
				process: false,
			},
		}),
		wasm(),
	],
	base: "/",
	assetsInclude: ["**/*.glb", "**/*.hdr", "**/*.gltf", "**/*.bin"],
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
		},
	},
	publicDir: "public",
	server: {
		host: "127.0.0.1",
		port: 5173,
		strictPort: true,
	},
	build: {
		minify: "esbuild",
		chunkSizeWarningLimit: 2500,
		assetsDir: "assets",
		modulePreload: {
			polyfill: true,
			resolveDependencies: (_filename, deps, { hostType }) => {
				if (hostType === "html") {
					return deps.filter((dep) => !dep.includes("vendor-rapier3d"))
				}
				return deps
			},
		},
		cssMinify: true,
		cssCodeSplit: true,
		rollupOptions: {
			input: {
				main: path.resolve(__dirname, "index.html"),
				meadow: path.resolve(__dirname, "meadow.html"),
			},
			output: {
				experimentalMinChunkSize: 30000,
				chunkFileNames: "assets/js/[name]-[hash].js",
				entryFileNames: "assets/js/[name]-[hash].js",
				assetFileNames: (assetInfo) => {
					const fileName = assetInfo.name ?? "unknown"
					const extType = fileName.split(".").pop()?.toLowerCase() ?? ""

					if (/glb|hdr|gltf|bin/i.test(extType)) {
						return `assets/models/[name]-[hash][extname]`
					}

					return `assets/[name]-[hash][extname]`
				},
				manualChunks(id) {
					if (id.includes("node_modules")) {
						if (id.includes("@react-three")) {
							return "vendor-react-three"
						} else if (id.includes("three")) {
							return "vendor-three"
						} else if (id.includes("@dimforge/rapier3d")) {
							return "vendor-rapier3d"
						}
						return "vendor"
					}
				},
			},
		},
	},
})
