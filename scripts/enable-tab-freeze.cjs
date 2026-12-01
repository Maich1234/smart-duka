const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const modules = join(__dirname, '..', 'node_modules');
const tabs = join(modules, 'expo-router', 'build', 'react-navigation', 'bottom-tabs', 'views');

function patch(file, before, after) {
  const source = readFileSync(file, 'utf8');
  if (source.includes(after)) return;
  if (!source.includes(before)) throw new Error('Recheck the tab freeze patch for ' + file);
  writeFileSync(file, source.replace(before, after));
}

// Expo Router currently hardcodes native tab freezing off.
patch(join(tabs, 'BottomTabView.js'), 'active: activityState,',
  'active: activityState,\n                        freezeOnBlur: descriptor.options.freezeOnBlur,');
patch(join(tabs, 'ScreenFallback.js'), 'function MaybeScreen({ enabled, active, ...rest })',
  'function MaybeScreen({ enabled, active, freezeOnBlur = false, ...rest })');
patch(join(tabs, 'ScreenFallback.js'), 'freezeOnBlur: false', 'freezeOnBlur: freezeOnBlur');

// Reset on refocus before a quick second blur can reuse a stale freeze flag.
// https://github.com/software-mansion/react-native-screens/issues/4518
const screens = join(modules, 'react-native-screens');
for (const entry of ['src/components/helpers/DelayedFreeze.tsx',
  'lib/commonjs/components/helpers/DelayedFreeze.js', 'lib/module/components/helpers/DelayedFreeze.js']) {
  const file = join(screens, entry);
  const source = readFileSync(file, 'utf8');
  const state = source.match(/^( +)const \[freezeState, setFreezeState\] = .*;$/m);
  if (!state) throw new Error('Recheck the rapid tab switching fix for ' + file);
  const indent = state[1];
  patch(file, state[0], [state[0], '', indent + 'if (!freeze && freezeState) {',
    indent + '  setFreezeState(false);', indent + '}'].join('\n'));
}
