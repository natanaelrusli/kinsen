/** Build identifier injected by vite.config.ts; matches /version.json of the same build. */
declare const __APP_BUILD_ID__: string
/** Latest release tag, e.g. v1.16.0. */
declare const __APP_VERSION__: string
/** Short commit SHA the build was made from. */
declare const __APP_COMMIT__: string
/** Commits made after the release tag (0 for a tagged release build). */
declare const __APP_COMMITS_AHEAD__: number
/** True when the build had uncommitted changes to tracked files. */
declare const __APP_DIRTY__: boolean
