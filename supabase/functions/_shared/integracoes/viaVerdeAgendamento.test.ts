import { assertEquals } from "jsr:@std/assert@1";

import { viaVerdeDevida } from "./viaVerdeAgendamento.ts";

const H = 3_600_000;
const agendado = Date.parse("2026-12-14T04:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

Deno.test("sem nenhuma tentativa desde o agendamento, está devida", () => {
  assertEquals(viaVerdeDevida(agendado, [], agendado), true);
});

Deno.test("regressão 14/12: uma falha às 04h é repetida 2 h depois", () => {
  const tentativas = [{ status: "failed", created_at: iso(agendado + 6_000) }];
  assertEquals(viaVerdeDevida(agendado, tentativas, agendado + 1 * H), false);
  assertEquals(viaVerdeDevida(agendado, tentativas, agendado + 2 * H + 60_000), true);
});

Deno.test("depois de uma execução concluída, não repete", () => {
  const tentativas = [
    { status: "failed", created_at: iso(agendado) },
    { status: "completed", created_at: iso(agendado + 2 * H) },
  ];
  assertEquals(viaVerdeDevida(agendado, tentativas, agendado + 10 * H), false);
});

Deno.test("para ao fim de 4 tentativas falhadas", () => {
  const tentativas = [0, 2, 4, 6].map((h) => ({
    status: "failed",
    created_at: iso(agendado + h * H),
  }));
  assertEquals(viaVerdeDevida(agendado, tentativas, agendado + 30 * H), false);
  assertEquals(viaVerdeDevida(agendado, tentativas.slice(0, 3), agendado + 30 * H), true);
});

Deno.test("concluída na semana anterior não conta para esta", () => {
  const tentativas = [{ status: "completed", created_at: iso(agendado - 168 * H) }];
  assertEquals(viaVerdeDevida(agendado, tentativas, agendado), true);
});

Deno.test("com uma execução em curso, não enfileira outra", () => {
  const tentativas = [{ status: "running", created_at: iso(agendado + 5 * 60_000) }];
  assertEquals(viaVerdeDevida(agendado, tentativas, agendado + 30 * 60_000), false);
});
