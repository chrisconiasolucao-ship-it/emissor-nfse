import { afterAll, describe, expect, it } from "vitest";
import { cenario, como, emTransacao, fecharBanco, recusa } from "./_db";

afterAll(fecharBanco);

describe("acesso só para buscar no ADN e baixar em lote (0034)", () => {
  it("conta sem o Emissor não cria nota nem registra cancelamento; com o Emissor, segue como antes", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await como(tx, "postgres");
      const antes = tx.uuid();
      await tx.query("insert into nota (empresa_id, id, descricao) values ($1, $2, 'x')", [c.A, antes]);
      await tx.query("update conta_modulo set liberado = false where conta_id = $1 and modulo = 'emissor'", [c.conta]);
      await tx.query("insert into conta_modulo (conta_id, modulo) values ($1, 'busca')", [c.conta]);
      expect(await recusa(tx, "insert into nota (empresa_id, id, descricao) values ($1, $2, 'x')", [c.A, tx.uuid()])).toBe("42501");
      expect(await recusa(tx, "update nota set situacao = 'na_fila' where id = $1", [antes])).toBe("42501");
      expect(await recusa(tx,
        "insert into evento_nota (empresa_id, nota_id, tipo, codigo_motivo, motivo, registrado_por) values ($1, $2, 'cancelamento', '1', 'motivo com mais de quinze letras', $3)",
        [c.A, antes, c.u.escritorio])).toBe("42501");
      // a busca no ADN guarda os XMLs em documento, que continua liberado
      expect((await tx.query("select app.conta_tem_modulo($1, 'busca') ok", [c.conta])).rows[0].ok).toBe(true);
      await tx.query("update conta_modulo set liberado = true where conta_id = $1 and modulo = 'emissor'", [c.conta]);
      await tx.query("insert into nota (empresa_id, id, descricao) values ($1, $2, 'x')", [c.A, tx.uuid()]);
    });
  });
});
