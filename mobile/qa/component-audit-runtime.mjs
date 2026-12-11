import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Test tooling stays outside the product's dependencies and lockfile.
// Point this variable at a separate node_modules containing the versions in README.
const dependencyDirectory = process.env.ELETRIGO_QA_DEPENDENCIES;
if (!dependencyDirectory) throw new Error('Define ELETRIGO_QA_DEPENDENCIES com o node_modules das ferramentas de QA externas.');
export const dependencyRoot = resolve(dependencyDirectory);
const require = createRequire(import.meta.url);
export const qaDependency = name => require(resolve(dependencyRoot, name));
export const mobileRoot = fileURLToPath(new URL('../', import.meta.url));
export const { JSDOM, VirtualConsole } = qaDependency('jsdom');
const { build } = qaDependency('esbuild');

export async function renderComponents() {
  const contents = `import React from 'react'; import {createRoot} from 'react-dom/client';
    import {ScrollView} from 'react-native';
    import {VehicleImage} from ${JSON.stringify(resolve(mobileRoot, 'src/ui.tsx'))};
    import {VehicleGallery} from ${JSON.stringify(resolve(mobileRoot, 'src/VehicleGallery.tsx'))};
    import {VehicleDetailPages} from ${JSON.stringify(resolve(mobileRoot, 'src/VehicleDetailPages.tsx'))};
    import {HelpContent} from ${JSON.stringify(resolve(mobileRoot, 'src/HelpContent.tsx'))};
    const root=createRoot(document.getElementById('root'));
    window.parentClicks=0; window.actionLog=[];
    window.renderImage=props=>root.render(<div onClick={()=>window.parentClicks++}><VehicleImage {...props}/></div>);
    window.renderGallery=vehicle=>root.render(<VehicleGallery vehicle={vehicle}/>);
    window.renderDetailPages=(vehicle,page)=>root.render(<VehicleDetailPages showVehicle={page==='vehicle'}
      overlay={<div data-secondary-page={page}>{page}</div>}>
      <ScrollView testID="qa-detail-scroll"><VehicleGallery key={vehicle.id} vehicle={vehicle}/></ScrollView>
    </VehicleDetailPages>);
    window.renderHelp=(chat=true)=>root.render(<HelpContent open={url=>window.actionLog.push({url})} onChat={chat?()=>window.actionLog.push({chat:true}):undefined}/>);`;
  const adapters = {
    'expo-font': `export const isLoaded=()=>true; export const isLoading=()=>false; export const loadAsync=async()=>{}; export const getLoadedFonts=()=>['ionicons'];`,
    'expo-image': `import React from 'react'; export function Image({source,onError,accessibilityLabel}) {
      window.imageCallbacks=window.imageCallbacks||{}; window.imageCallbacks[source.uri]=onError;
      return <img data-vehicle-image src={source.uri} alt={accessibilityLabel} onError={onError}/>;
    }`,
    'react-native-safe-area-context': `import React from 'react'; import {View} from 'react-native'; export const SafeAreaView=View; export const SafeAreaProvider=({children})=><View>{children}</View>;`,
    'expo-status-bar': `export const StatusBar=()=>null;`,
  };
  const bundle = await build({
    stdin: { contents, resolveDir: mobileRoot, loader: 'tsx', sourcefile: 'component-audit-entry.tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true' },
    alias: { react: resolve(dependencyRoot, 'react'), 'react-dom': resolve(dependencyRoot, 'react-dom'),
      'react-native': resolve(dependencyRoot, 'react-native-web') },
    loader: { '.js': 'jsx', '.ttf': 'dataurl', '.png': 'dataurl' },
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.jsx', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    plugins: [{ name: 'native-boundaries-only', setup(build) {
      build.onResolve({ filter: /^(expo-font|expo-image|expo-status-bar|react-native-safe-area-context)$/ }, args => ({ path: args.path, namespace: 'qa-native' }));
      build.onLoad({ filter: /.*/, namespace: 'qa-native' }, args => ({ contents: adapters[args.path], loader: 'tsx', resolveDir: dependencyRoot }));
    } }],
  });
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(String(error)));
  const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', {
    url: 'https://test.eletrigo.invalid/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  });
  const { window } = dom;
  const effects = { network: 0, browser: 0 };
  window.fetch = () => { effects.network++; throw Error('Unexpected request'); };
  window.XMLHttpRequest.prototype.open = () => { effects.network++; throw Error('Unexpected request'); };
  window.open = () => { effects.browser++; throw Error('Unexpected browser launch'); };
  window.eval(bundle.outputFiles[0].text);
  const tick = () => new Promise(resolve => setTimeout(resolve, 10));
  async function waitFor(check) {
    for (let i = 0; i < 50; i++) { if (check()) return; await tick(); }
    throw Error('Rendered state was not reached: ' + JSON.stringify({ text: window.document.body.textContent,
      buttons: [...window.document.querySelectorAll('[role="button"]')].map(node => ({
        label: node.getAttribute('aria-label'), selected: node.getAttribute('aria-selected'), pressed: node.getAttribute('aria-pressed'),
        image: node.querySelector('img')?.getAttribute('src'),
      })), errors }));
  }
  return { dom, window, errors, effects, tick, waitFor };
}
