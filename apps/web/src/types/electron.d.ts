export interface IElectronAPI {
  toggleMaximize: () => void;
  minimize: () => void;
  close: () => void;
}

declare global {
  interface Window {
    electron: IElectronAPI;
  }
}
