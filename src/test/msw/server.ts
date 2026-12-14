import { setupServer } from 'msw/node';
import { engineHandlers } from './engine';

/** MSW server for unit tests: every engine call is answered from the recorded fixtures. */
export const server = setupServer(...engineHandlers());
