interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  server?: { url?: string; cleartext?: boolean; androidScheme?: string };
  android?: { allowMixedContent?: boolean; captureInput?: boolean; webContentsDebuggingEnabled?: boolean };
  plugins?: Record<string, unknown>;
}

const serverUrl = process.env['APP_URL'];

const config: CapacitorConfig = {
  appId: 'com.mediassist.ai',
  appName: 'MediAssist AI',
  webDir: 'dist',
  server: serverUrl
    ? {
        url: serverUrl,
        cleartext: false,
      }
    : {
        androidScheme: 'https',
      },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#005a9e',
      showSpinner: false,
    },
  },
};

export default config;
