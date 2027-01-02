import { afterAll, describe, expect, it } from "vitest";
import { cenario, como, emTransacao, fecharBanco, recusa } from "./_db";

afterAll(fecharBanco);
const LIGAR = "select fn_iniciar_teste_emissao($1, $2)::text ate";

describe("teste grátis da emissão (0049)", () => {
  it("liga uma vez, emite até o último dia e volta sozinho a só buscar", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      const nova = () => ["insert into nota (empresa_id, id, descricao) values ($1, $2, 'x')", [c.A, tx.uuid()]] as const;
      // conta com a emissão completa não liga teste
      expect(await recusa(tx, LIGAR, [c.conta, c.u.escritorio])).toBe("P0001");
      await tx.query("update conta_modulo set liberado = false where conta_id = $1 and modulo = 'emissor'", [c.conta]);
      // sem a busca também não
      expect(await recusa(tx, LIGAR, [c.conta, c.u.escritorio])).toBe("P0001");
      await tx.query("insert into conta_modulo (conta_id, modulo) values ($1, 'busca')", [c.conta]);
      await tx.query("update conta set situacao = 'suspensa' where id = $1", [c.conta]);
      expect(await recusa(tx, LIGAR, [c.conta, c.u.escritorio])).toBe("P0001");
      await tx.query("update conta set situacao = 'teste', cortesia_ate = null where id = $1", [c.conta]);
      expect(await recusa(tx, ...(nova() as unknown as [string, unknown[]]))).toBe("42501");

      const { rows } = await tx.query(LIGAR, [c.conta, c.u.escritorio]);
      expect(rows[0].ate).toBe((await tx.query("select ((now() at time zone 'America/Sao_Paulo')::date + 7)::text d")).rows[0].d);
      await tx.query(...(nova() as unknown as [string, unknown[]]));
      await tx.query("update conta_modulo set ate = (now() at time zone 'America/Sao_Paulo')::date where conta_id = $1 and modulo = 'emissor'", [c.conta]);
      await tx.query(...(nova() as unknown as [string, unknown[]]));
      await tx.query("update conta_modulo set ate = ate - 1 where conta_id = $1 and modulo = 'emissor'", [c.conta]);
      expect(await recusa(tx, ...(nova() as unknown as [string, unknown[]]))).toBe("42501");
      expect((await tx.query("select app.conta_tem_modulo($1, 'busca') ok", [c.conta])).rows[0].ok).toBe(true);
      // segunda vez, não
      expect(await recusa(tx, LIGAR, [c.conta, c.u.escritorio])).toBe("P0001");
    });
  });

  it("pela tela ninguém liga direto nem lê a tabela", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await como(tx, "authenticated", c.u.escritorio);
      expect(await recusa(tx, LIGAR, [c.conta, c.u.escritorio])).toBe("42501");
      expect(await recusa(tx, "select * from teste_emissao")).toBe("42501");
      expect(await recusa(tx, "insert into teste_emissao (conta_id, ate) values ($1, current_date)", [c.conta])).toBe("42501");
    });
  });
});
