import { afterAll, describe, expect, it } from "vitest";
import { cenario, como, emTransacao, fecharBanco, recusa, type Tx } from "./_db";

afterAll(fecharBanco);

async function cobranca(tx: Tx, conta: string, tipo: "empresa" | "escritorio", empresas: string[], atraso: number, situacao = "OVERDUE") {
  const id = tx.uuid();
  await tx.query(
    "insert into cobranca (id, conta_id, tipo, situacao, pagador_nome, pagador_documento, pagador_email, valor, primeiro_vencimento) values ($1,$2,$3,'ativa','X','11222333000181','x@teste.invalid',49.90,current_date)",
    [id, conta, tipo],
  );
  for (const e of empresas) await tx.query("insert into cobranca_empresa (empresa_id, cobranca_id) values ($1,$2)", [e, id]);
  await tx.query("insert into cobranca_fatura (asaas_id, cobranca_id, situacao, valor, vencimento) values ($1,$2,$3,49.90,(now() at time zone 'America/Sao_Paulo')::date - $4::int)", [`pay_${id}`, id, situacao, atraso]);
  return id;
}
async function rascunho(tx: Tx, empresa: string, tomador: string) {
  const id = tx.uuid();
  await tx.query(
    "insert into nota (empresa_id, id, tomador_id, descricao, valor_servico, competencia, codigo_tributacao_nacional, cod_municipio_prestacao) values ($1,$2,$3,'x',10,'2026-12-01','010601','4301602')",
    [empresa, id, tomador],
  );
  return id;
}
const EMITIR = "update nota set situacao = 'na_fila' where id = $1";

describe("mensalidade (0045)", () => {
  it("atraso de uma empresa para só ela; a outra do mesmo escritório segue emitindo; pagou, volta", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      const [a, b] = [await rascunho(tx, c.A, c.tomA), await rascunho(tx, c.B, c.tomB)];
      const k = await cobranca(tx, c.conta, "empresa", [c.A], 11);
      await como(tx, "authenticated", c.u.escritorio);
      expect(await recusa(tx, EMITIR, [a])).toBe("P0001");
      await tx.query(EMITIR, [b]);
      await como(tx, "postgres");
      await tx.query("update cobranca_fatura set situacao = 'RECEIVED' where cobranca_id = $1", [k]);
      await tx.query(EMITIR, [a]);
    });
  });

  it("10 dias ainda emite; sem trava, com prazo combinado ou encerrada também", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      const k = await cobranca(tx, c.conta, "empresa", [c.A], 10);
      const travada = async () => (await tx.query("select app.empresa_travada_por_atraso($1) t", [c.A])).rows[0].t;
      expect(await travada()).toBe(false);
      await tx.query("update cobranca_fatura set vencimento = vencimento - 1");
      expect(await travada()).toBe(true);
      await tx.query("update cobranca set trava_atraso = false where id = $1", [k]);
      expect(await travada()).toBe(false);
      await tx.query("update cobranca set trava_atraso = true, prazo_ate = (now() at time zone 'America/Sao_Paulo')::date where id = $1", [k]);
      expect(await travada()).toBe(false);
      await tx.query("update cobranca set prazo_ate = prazo_ate - 1 where id = $1", [k]);
      expect(await travada()).toBe(true);
      await tx.query("update cobranca set situacao = 'cancelada' where id = $1", [k]);
      expect(await travada()).toBe(false);
    });
  });

  it("escritório que paga (0046): param todas as empresas dele, menos a que paga a própria; uma mensalidade por escritório", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      const [a, b] = [await rascunho(tx, c.A, c.tomA), await rascunho(tx, c.B, c.tomB)];
      await cobranca(tx, c.conta, "escritorio", [], 30);
      expect(await recusa(tx, EMITIR, [a])).toBe("P0001");
      expect(await recusa(tx, EMITIR, [b])).toBe("P0001");
      const k = await cobranca(tx, c.conta, "empresa", [c.B], 0, "PENDING");
      await tx.query(EMITIR, [b]);
      expect(await recusa(tx, "insert into cobranca_empresa (empresa_id, cobranca_id) values ($1,$2)", [c.B, k])).toBe("23505");
      expect(await recusa(tx, "insert into cobranca (conta_id, tipo, pagador_nome, pagador_documento, pagador_email, valor, primeiro_vencimento) values ($1,'escritorio','X','11222333000181','x@x',1,current_date)", [c.conta])).toBe("23505");
    });
  });

  it("conta na faixa só empresa ativa com nota emitida (0046); a tela não chama a contagem", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      const contam = async () => (await tx.query("select empresa_id from fn_empresas_que_emitem() where empresa_id = any($1)", [[c.A, c.B]])).rows.map((r) => r.empresa_id);
      const situacao = (e: string, s: string) => tx.query("update nota set situacao = $2 where empresa_id = $1", [e, s]);
      await rascunho(tx, c.A, c.tomA);
      await rascunho(tx, c.B, c.tomB);
      await tx.query("set local session_replication_role = replica"); // sem as travas de emissão: aqui só importa a contagem
      await situacao(c.A, "rejeitada");
      await situacao(c.B, "rascunho");
      expect(await contam()).toEqual([]);
      for (const s of ["autorizada", "cancelada", "substituida"]) {
        await situacao(c.A, s);
        expect(await contam(), s).toEqual([c.A]);
      }
      await tx.query("update empresa set ativa = false where id = $1", [c.A]);
      expect(await contam()).toEqual([]);
      await tx.query("set local session_replication_role = origin");
      await como(tx, "authenticated", c.u.escritorio);
      expect(await recusa(tx, "select * from fn_empresas_que_emitem()")).toBe("42501");
    });
  });

  it("ninguém lê nem grava cobrança pela tela", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await cobranca(tx, c.conta, "empresa", [c.A], 1);
      await como(tx, "authenticated", c.u.escritorio);
      for (const t of ["cobranca", "cobranca_empresa", "cobranca_fatura", "cobranca_faixa"]) expect(await recusa(tx, `select * from ${t}`), t).toBe("42501");
      expect(await recusa(tx, "delete from cobranca_empresa where empresa_id = $1", [c.A])).toBe("42501");
    });
  });
});
