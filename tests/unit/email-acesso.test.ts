import { describe, expect, it } from "vitest";
import { montarEmailAcesso } from "@/lib/envio/acesso";

describe("e-mail de acesso", () => {
  it("liberado: manda entrar com a senha do pedido, sem falar em criar senha", () => {
    const m = montarEmailAcesso({ nome: "Maria Souza", link: "https://app/login", tipo: "liberado", validade: "24 horas" });
    expect(m.assunto).toMatch(/liberado/);
    expect(m.texto).toContain("Olá, Maria!");
    expect(m.texto).toContain("senha que você criou");
    expect(m.html).toContain("Entrar no Teu Emissor");
    expect(m.html).not.toContain("Criar minha senha");
  });
  it("convite: botão de criar senha e validade do link", () => {
    const m = montarEmailAcesso({ nome: "<João>", link: "https://app/convite?token=a&tipo=invite", tipo: "convite", validade: "24 horas" });
    expect(m.html).toContain("Criar minha senha");
    expect(m.html).toContain("&lt;João&gt;");
    expect(m.html).toContain("token=a&amp;tipo=invite");
    expect(m.texto).toContain("24 horas");
  });
});
