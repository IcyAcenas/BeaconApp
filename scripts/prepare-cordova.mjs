import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'www');

await mkdir(www, { recursive: true });

for (const file of ['index.html', 'script.js', 'style.css']) {
    await cp(path.join(root, file), path.join(www, file));
}
await cp(path.join(root, 'images'), path.join(www, 'images'), { recursive: true });

const targetIndexPath = path.join(www, 'index.html');
let index = await readFile(targetIndexPath, 'utf8');
const appScript = '    <script src="script.js"></script>';
if (!index.includes(appScript)) {
    throw new Error('Could not find the app script tag in index.html.');
}
index = index.replace(
    appScript,
    [
        '    <script src="cordova.js"></script>',
        '    <script src="cordova-auth-config.js"></script>',
        appScript
    ].join('\n')
);
await writeFile(targetIndexPath, index);

try {
    await cp(
        path.join(root, 'cordova-auth-config.js'),
        path.join(www, 'cordova-auth-config.js')
    );
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await writeFile(
        path.join(www, 'cordova-auth-config.js'),
        'window.BEACON_GOOGLE_WEB_CLIENT_ID = "";\n'
    );
}

console.log('Prepared Cordova web assets in www/.');
