/**
 * The extension page entry: a full-screen picker for the LiteLLM proxy shown
 * in OpenChamber's native Usage section.
 */
import { connectHost } from '@openchamber/sdk';
import { start } from './app.ts';

const host = connectHost();
const root = document.getElementById('root');

if (root) start(host, root);
