// Vite turns imported images into URLs (the apps get the same declaration from vite/client).
declare module '*.png' {
  const src: string;
  export default src;
}
