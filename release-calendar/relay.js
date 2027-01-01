// Relais entre Discord et l'application (Durable Object) : Discord n'envoie les commandes d'un bot qu'à une adresse, le
// Worker. L'application ouverte garde une connexion ici et reçoit ce qui la concerne ; elle répond elle-même à Discord.
//
//   GET  /connect  (WebSocket) : l'application se connecte (clé vérifiée par le Worker avant d'arriver ici) ;
//   POST /deliver  : transmet une interaction. 200 si l'application l'a prise en charge, 503 sinon ;
//   GET  /status   : { connected }.
//
// Messages : { id, interaction } vers l'application, { ack: id } en retour, « ping » / « pong » pour savoir si l'autre est là.

/** Discord attend une réponse en 3 s : au-delà de ce délai sans accusé, le Worker répond à la place de l'application. */
export const ACK_TIMEOUT = 1500;
export const PING = "ping";
export const PONG = "pong";

const openedAt = (socket) => socket.deserializeAttachment()?.at ?? 0;

export class Relay {
  constructor(state) {
    this.state = state;
    this.waiting = new Map();
    // Répondu sans réveiller l'objet : une connexion ouverte toute la journée ne coûte rien.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/connect") {
      const [client, server] = Object.values(new WebSocketPair());
      this.state.acceptWebSocket(server);
      server.serializeAttachment({ at: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    }
    if (pathname === "/deliver") return new Response(null, { status: (await this.deliver(await request.text())) ? 200 : 503 });
    return Response.json({ connected: this.state.getWebSockets().length > 0 });
  }

  /** À la connexion la plus récente ; une autre, restée ouverte après une coupure, n'est essayée que si l'envoi échoue. */
  async deliver(interaction) {
    const id = crypto.randomUUID();
    const message = `{"id":"${id}","interaction":${interaction}}`;
    const acknowledged = new Promise((resolve) => this.waiting.set(id, resolve));
    try {
      const sent = this.state.getWebSockets().sort((a, b) => openedAt(b) - openedAt(a)).some((socket) => {
        try {
          socket.send(message);
          return true;
        } catch {
          return false;
        }
      });
      if (!sent) return false;
      let timer;
      const late = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ACK_TIMEOUT); });
      const taken = await Promise.race([acknowledged, late]);
      clearTimeout(timer);
      return taken;
    } finally {
      this.waiting.delete(id);
    }
  }

  webSocketMessage(_, message) {
    try {
      this.waiting.get(JSON.parse(message).ack)?.(true);
    } catch {
      /* message illisible : ignoré, le délai fera répondre le Worker */
    }
  }

  webSocketClose(socket) {
    try { socket.close(); } catch { /* déjà fermée */ }
  }
}
