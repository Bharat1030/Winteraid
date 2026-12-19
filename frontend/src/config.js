import { Amplify } from 'aws-amplify';

// These values are public identifiers, not secrets. Never put keys or passwords here.
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const userPoolId = import.meta.env.VITE_USER_POOL_ID;
const userPoolClientId = import.meta.env.VITE_USER_POOL_CLIENT_ID;

export const configured = Boolean(API_URL && userPoolId && userPoolClientId);

if (configured) {
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } });
}