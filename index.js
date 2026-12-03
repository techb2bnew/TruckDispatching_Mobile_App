/**
 * @format
 */

// LiveKit/WebRTC globals (DOMException, etc.) must exist before the voice SDK is loaded,
// so App is required after registerGlobals() instead of being imported (imports are hoisted).
import { registerGlobals } from '@livekit/react-native';
import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';

registerGlobals();

const App = require('./App').default;

AppRegistry.registerComponent(appName, () => App);
