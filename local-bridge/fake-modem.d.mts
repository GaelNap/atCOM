/** Types of fake-modem.mjs for the web app's virtual bridge; the code is in that file. */

export const FAKE_PATH: string;
export const FAKE_PORT_INFO: Readonly<{ path: string; friendlyName: string; manufacturer: string }>;
export const FAKE_GET_RESPONSE: string;

export class FakeModem {
  /** `onData` receives what the modem sends: echo, answers, URCs. */
  constructor(onData: (bytes: Uint8Array) => void);
  /** Bytes written to the modem: commands and their line endings. */
  write(bytes: Uint8Array): void;
  /** Stops every pending answer and URC timer. */
  close(): void;
}
