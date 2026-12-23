declare module '3dmol' {
  const $3Dmol: any;
  export default $3Dmol;
  export const createViewer: (element: HTMLElement, config?: any) => any;
  export const rasmolElementColors: any;
  export const SurfaceType: any;
}
