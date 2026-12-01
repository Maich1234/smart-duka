const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const packageRoot = join(__dirname, '..', 'node_modules', 'react-native-collapsible-tabs-native');
const manifest = require(join(packageRoot, 'package.json'));
if (manifest.version !== '0.9.2') throw new Error('Recheck the collapsible-tabs ref fix for this version.');

const file = join(packageRoot, 'src', 'TabBar.tsx');
const original = 'useRef<ScrollView>(null)';
const fixed = 'useRef<React.ComponentRef<typeof ScrollView>>(null)';
const source = readFileSync(file, 'utf8');
if (source.includes(original)) {
  // This package publishes its TypeScript source. RN 0.88 distinguishes the component and ref types.
  writeFileSync(file, source.replace(original, fixed));
} else if (!source.includes(fixed)) {
  throw new Error('Could not apply the collapsible-tabs ref fix.');
}
