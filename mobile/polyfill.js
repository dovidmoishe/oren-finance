// polyfill.js
import { install } from 'react-native-quick-crypto'

install()

// Privy's own shims (after quick-crypto, which they build on).
require('@privy-io/expo/polyfills')
