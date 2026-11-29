import { afterAll, describe, expect, it } from "vitest";
import { cenario, como, emTransacao, fecharBanco, recusa } from "./_db";

afterAll(fecharBanco);

describe("contas separadas (0023)", () => {
  it("escritório de uma conta não vê nem grava nada de outra conta", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await como(tx, "authenticated", c.u.escritorioOutro);
      const empresas = await tx.query("select id from empresa");
      expect(empresas.rows.map((r) => r.id)).toEqual([c.C]);
      for (const t of ["nota", "tomador", "documento", "auditoria"]) {
        expect((await tx.query(`select count(*)::int n from ${t} where empresa_id in ($1, $2)`, [c.A, c.B])).rows[0].n, t).toBe(0);
      }
      expect((await tx.query("select count(*)::int n from perfil_usuario where conta_id = $1", [c.conta])).rows[0].n).toBe(0);
      expect((await tx.query("select count(*)::int n from conta")).rows[0].n).toBe(1);
      await recusa(tx, "insert into tomador (empresa_id, tipo_documento, documento, nome) values ($1,'CPF','39053344705','X')", [c.A]);
      expect((await tx.query("update empresa set razao_social = 'X' where id = $1", [c.A])).rowCount).toBe(0);
      // empresa nova fica na conta de quem criou, mesmo pedindo outra
      await recusa(tx, "insert into empresa (cnpj, razao_social, regime, cod_municipio, conta_id) values ('11222333000181','X','ME','4301602',$1)", [c.conta]);
      const nova = await tx.query("insert into empresa (cnpj, razao_social, regime, cod_municipio) values ('11222333000181','X','ME','4301602') returning conta_id");
      expect(nova.rows[0].conta_id).toBe(c.contaOutra);
    });
  });

  it("escritório continua vendo todas as empresas da própria conta", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await como(tx, "authenticated", c.u.escritorio);
      const ids = (await tx.query("select id from empresa order by razao_social")).rows.map((r) => r.id);
      expect(ids).toEqual([c.A, c.B]);
    });
  });

  it("conta suspensa ou cortesia vencida não manda nota nova para a fila", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await como(tx, "postgres");
      const rascunho = tx.uuid();
      await tx.query("insert into nota (empresa_id, id, descricao) values ($1, $2, 'x')", [c.A, rascunho]);
      await tx.query("update conta set situacao = 'suspensa' where id = $1", [c.conta]);
      expect(await recusa(tx, "update nota set situacao = 'na_fila' where id = $1", [rascunho])).toBe("42501");
      await tx.query("update conta set situacao = 'teste', cortesia_ate = current_date - 1 where id = $1", [c.conta]);
      expect(await recusa(tx, "update nota set situacao = 'na_fila' where id = $1", [rascunho])).toBe("42501");
      await tx.query("update conta set cortesia_ate = current_date + 30 where id = $1", [c.conta]);
      await tx.query("update nota set situacao = 'na_fila' where id = $1", [rascunho]);
      expect((await tx.query("select situacao from nota where id = $1", [rascunho])).rows[0].situacao).toBe("na_fila");
    });
  });

  it("usuário de cliente fica sempre na conta da empresa dele", async () => {
    await emTransacao(async (tx) => {
      const c = await cenario(tx);
      await como(tx, "postgres");
      const novo = tx.uuid();
      await tx.query("insert into auth.users (id, email) values ($1, 'novo@teste.invalid')", [novo]);
      await tx.query("insert into perfil_usuario (usuario_id, empresa_id, papel, conta_id) values ($1, $2, 'cliente_usuario', $3)", [novo, c.C, c.conta]);
      expect((await tx.query("select conta_id from perfil_usuario where usuario_id = $1", [novo])).rows[0].conta_id).toBe(c.contaOutra);
    });
  });
});
