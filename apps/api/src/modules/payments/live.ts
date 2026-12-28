import {
  LIVE_PING_SECONDS,
  LIVE_SIGNED_OUT,
  liveHelloSchema,
  type LiveMessage,
} from '@chakam/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { RawData, WebSocket } from 'ws';

import type { Config } from '../../config';
import { memberships, sessions, users } from '../../db/schema';
import { causeOf } from '../../errors';
import type { Role } from '../../permissions';
import { readToken } from '../auth/sessions';

export type LiveOptions = { helloMs?: number };
/** Tells a shop's phones that something changed. Call it only after the database has committed. */
export type Announce = (shopId: string, message: LiveMessage) => Promise<void>;

type Phone = { shopId: string; chainId: string; userId: string };
type Listener = Phone & { role: Role };
/** Staff do not see the balance or manage people, so they do not hear about these. */
const ownersOnly = new Set<LiveMessage['type']>(['withdrawal.updated', 'staff.updated']);

function send(socket: WebSocket, message: LiveMessage) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/**
 * The phones connected to this server. They are kept in memory, so this works for one server. With
 * several, each would also need to hear about payments that another one processed.
 */
export class LiveUpdates {
  private readonly phones = new Map<WebSocket, Phone>();
  /** How long a new connection has to say who it is. */
  readonly helloMs: number;

  constructor(
    private readonly pool: Pool,
    { helloMs = 10_000 }: LiveOptions = {},
  ) {
    this.helloMs = helloMs;
  }

  add(socket: WebSocket, phone: Phone) {
    this.phones.set(socket, phone);
  }

  remove(socket: WebSocket) {
    this.phones.delete(socket);
  }

  connectedUsers(): Set<string> {
    return new Set([...this.phones.values()].map(({ userId }) => userId));
  }

  /** Hangs up on someone at once. Their phone finds out it is signed out when it tries again. */
  disconnect(userId: string) {
    for (const [socket, phone] of this.phones) {
      if (phone.userId === userId) socket.close(LIVE_SIGNED_OUT);
    }
  }

  async saw(userId: string) {
    await drizzle(this.pool)
      .update(users)
      .set({ lastSeenAt: new Date() })
      .where(eq(users.id, userId));
  }

  /** The shop this sign-in may listen to. Also finds nothing if they signed out or were removed. */
  async findShops(chainIds: string[]): Promise<Listener[]> {
    return drizzle(this.pool)
      .selectDistinct({
        chainId: sessions.chainId,
        shopId: memberships.shopId,
        role: memberships.role,
        userId: sessions.userId,
      })
      .from(sessions)
      .innerJoin(memberships, eq(memberships.userId, sessions.userId))
      .where(
        and(
          inArray(sessions.chainId, chainIds),
          isNull(sessions.endedAt),
          eq(memberships.status, 'active'),
        ),
      );
  }

  /**
   * Checks who may listen every time, not only when they connect. A connection can stay open for
   * hours, and someone who signed out or was removed must not hear another amount.
   */
  readonly announce: Announce = async (shopId, message) => {
    const listening = [...this.phones].filter(([, phone]) => phone.shopId === shopId);
    if (listening.length === 0) return;
    const found = await this.findShops(listening.map(([, { chainId }]) => chainId));
    const roles = new Map(found.filter((f) => f.shopId === shopId).map((f) => [f.chainId, f.role]));
    for (const [socket, { chainId }] of listening) {
      const role = roles.get(chainId);
      if (!role) socket.close(LIVE_SIGNED_OUT);
      else if (role === 'owner' || !ownersOnly.has(message.type)) send(socket, message);
    }
  };
}

type Options = { config: Config; live: LiveUpdates };

/** Registered after @fastify/websocket. */
export function liveRoutes(app: FastifyInstance, { config, live }: Options) {
  app.get('/live', { websocket: true }, (socket, request) => {
    const signedOut = () => socket.close(LIVE_SIGNED_OUT);
    const tooSlow = setTimeout(signedOut, live.helloMs);

    // A phone that lost its signal never says goodbye. If it misses a ping, let it go.
    let answered = true;
    socket.on('pong', () => (answered = true));
    const pings = setInterval(() => {
      if (!answered) return socket.terminate();
      answered = false;
      socket.ping();
      // The phone's code cannot see the ping above, so it gets one it can read.
      send(socket, { type: 'ping' });
    }, LIVE_PING_SECONDS * 1000);

    socket.on('error', (error) => request.log.warn({ err: error }, 'Live connection failed'));
    let userId: string | undefined;
    const saw = () => {
      if (!userId) return;
      live
        .saw(userId)
        .catch((error) => request.log.warn({ err: causeOf(error) }, 'Last seen was not saved'));
    };
    socket.on('close', () => {
      saw();
      clearTimeout(tooSlow);
      clearInterval(pings);
      live.remove(socket);
    });

    // Only the first message counts. It says who this is.
    socket.once('message', async (data) => {
      clearTimeout(tooSlow);
      try {
        const token = readHello(data);
        const chainId = token && (await readToken(config, token));
        const [phone] = chainId ? await live.findShops([chainId]) : [];
        if (!phone) return signedOut();
        if (socket.readyState !== socket.OPEN) return;
        live.add(socket, phone);
        userId = phone.userId;
        saw();
        send(socket, { type: 'ready' });
      } catch (error) {
        // Our fault, not theirs. The phone will connect again.
        request.log.error({ err: causeOf(error) }, 'Could not start a live connection');
        socket.close(1011);
      }
    });
  });
}

function readHello(data: RawData): string | undefined {
  try {
    return liveHelloSchema.parse(JSON.parse(data.toString())).token;
  } catch {
    return undefined;
  }
}
