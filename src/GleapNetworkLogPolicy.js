/** Decides which network data may be logged. An app call wins over the dashboard setting. */
export class GleapNetworkLogPolicy {
  startByApp() {
    throw new Error('not implemented');
  }
}
