import appJson from './app.json' with { type: 'json' };

export default ({ config }) => ({
  ...appJson.expo,
  ...config,
  ...(process.env.EXPO_BASE_URL
    ? {
        experiments: {
          ...appJson.expo.experiments,
          baseUrl: process.env.EXPO_BASE_URL,
        },
      }
    : {}),
});
