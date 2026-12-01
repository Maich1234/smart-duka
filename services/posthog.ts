import Constants from 'expo-constants';
import PostHog from 'posthog-react-native';

const projectToken = Constants.expoConfig?.extra?.posthogProjectToken as string | undefined;
const host = Constants.expoConfig?.extra?.posthogHost as string | undefined;

function missingConfigurationError(variableName: string) {
  return `${variableName} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variableName} is configured`;
}

if (!projectToken || !host) {
  if (__DEV__) {
    throw new Error(missingConfigurationError(!projectToken ? 'EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN' : 'EXPO_PUBLIC_POSTHOG_HOST'));
  }
}

export const posthog = projectToken && host
  ? new PostHog(projectToken, {
    host,
    logs: {
      serviceName: 'duqana-mobile',
      serviceVersion: Constants.expoConfig?.version,
      environment: __DEV__ ? 'development' : 'production',
    },
    errorTracking: {
      autocapture: {
        uncaughtExceptions: true,
        unhandledRejections: true,
      },
    },
  })
  : undefined;

type PostHogLogAttributes = Record<string, string | number | boolean>;

export const posthogLog = {
  info: (body: string, attributes: PostHogLogAttributes) => posthog?.logger.info(body, attributes),
};
