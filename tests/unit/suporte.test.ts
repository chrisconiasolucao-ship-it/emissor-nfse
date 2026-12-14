import { describe, expect, it } from "vitest";
import { linkSuporte, SUPORTE_WHATSAPP } from "@/lib/suporte";

describe("suporte pelo WhatsApp", () => {
  it("número com país e DDD 55", () => {
    expect(SUPORTE_WHATSAPP).toBe("5555999229619");
  });
  it("link wa.me com a mensagem codificada", () => {
    expect(linkSuporte("Olá! Ajuda & dúvida")).toBe("https://wa.me/5555999229619?text=Ol%C3%A1!%20Ajuda%20%26%20d%C3%BAvida");
  });
});
