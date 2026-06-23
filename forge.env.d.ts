// @electron-forge/plugin-vite 注入的全局常量（main 进程加载 renderer 用）
declare global {
  const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined
  const MAIN_WINDOW_VITE_NAME: string
}

export {}
