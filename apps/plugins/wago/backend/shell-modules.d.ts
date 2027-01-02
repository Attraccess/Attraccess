/** Shell scripts are bundled as text (see `apps/plugins/scripts/esbuild-backend.mjs` and the Jest configuration). */
declare module '*.sh' {
  const script: string;
  export default script;
}
