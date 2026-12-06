import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const expectedProjectId = 'beacon-a6424';
const expectedAppId = 'com.icyacenas.beaconapp';

async function readRequiredFile(name, setupStep) {
    try {
        return await readFile(path.join(root, name), 'utf8');
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new Error(`Missing ${name}. ${setupStep}`);
    }
}

const androidConfigText = await readRequiredFile(
    'google-services.json',
    'Download the Android app config from Firebase Console to the repository root.'
);
const iosConfig = await readRequiredFile(
    'GoogleService-Info.plist',
    'Download the iOS app config from Firebase Console to the repository root.'
);
const authConfig = await readRequiredFile(
    'cordova-auth-config.js',
    'Copy cordova-auth-config.example.js to cordova-auth-config.js and set the Google Web client ID.'
);

let androidConfig;
try {
    androidConfig = JSON.parse(androidConfigText);
} catch (error) {
    throw new Error(`google-services.json is not valid JSON: ${error.message}`);
}

if (androidConfig.project_info?.project_id !== expectedProjectId) {
    throw new Error(`google-services.json must belong to Firebase project "${expectedProjectId}".`);
}

const androidApp = androidConfig.client?.find(
    (client) => client.client_info?.android_client_info?.package_name === expectedAppId
);
if (!androidApp) {
    throw new Error(`google-services.json must contain the Android app "${expectedAppId}".`);
}

const webClientId = androidApp.oauth_client?.find((client) => client.client_type === 3)?.client_id;
if (!webClientId) {
    throw new Error('google-services.json is missing the Google OAuth Web client ID. Enable Google sign-in in Firebase Authentication.');
}

if (!iosConfig.includes(expectedAppId)) {
    throw new Error(`GoogleService-Info.plist must belong to the iOS app "${expectedAppId}".`);
}

const configuredWebClientId = authConfig.match(
    /window\.BEACON_GOOGLE_WEB_CLIENT_ID\s*=\s*['"]([^'"]+)['"]/
)?.[1];
if (!configuredWebClientId || configuredWebClientId.startsWith('YOUR_')) {
    throw new Error('Set the Google Web client ID in cordova-auth-config.js.');
}
if (configuredWebClientId !== webClientId) {
    throw new Error('The Web client ID in cordova-auth-config.js does not match google-services.json.');
}

console.log('Cordova Firebase app configuration is ready.');
