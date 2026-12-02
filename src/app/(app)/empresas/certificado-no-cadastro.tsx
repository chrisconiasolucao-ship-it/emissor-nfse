"use client";

import Link from "next/link";
import { useState } from "react";

type Opcao = { id: string; rotulo: string };

/**
 * Cadastro à mão: já escolhe com que certificado a empresa vai emitir, cancelar e buscar no ADN,
 * sem precisar salvar e depois editar. Procurador da conta ou envio do .pfx (responsável legal ou da empresa).
 */
export function CertificadoNoCadastro({ procuradores }: { procuradores: Opcao[] }) {
  const [escolha, setEscolha] = useState(procuradores[0] ? procuradores[0].id : "responsavel");
  const envia = escolha === "responsavel" || escolha === "empresa";
  return (
    <fieldset className="largo grade" style={{ border: "1px solid var(--borda)", borderRadius: "var(--raio-p)", padding: 12 }}>
      <legend style={{ padding: "0 6px", fontWeight: 600 }}>Certificado para emitir e buscar no ADN</legend>
      <label className="largo">Emitir, cancelar e buscar notas no ADN com
        <select name="cert_escolha" value={escolha} onChange={(e) => setEscolha(e.target.value)}>
          {procuradores.map((p) => <option key={p.id} value={p.id}>{p.rotulo}</option>)}
          <option value="responsavel">Certificado do responsável legal ou sócio (e-CPF): enviar agora</option>
          <option value="empresa">Certificado da própria empresa (e-CNPJ): enviar agora</option>
          <option value="depois">Vincular depois (a emissão e a busca no ADN ficam paradas)</option>
        </select>
        <span className="suave">
          {procuradores.length === 0
            ? <>Nenhum certificado de procurador cadastrado na conta. Para usar o do escritório, cadastre em <Link href="/empresas/procuradores">Certificados de procurador</Link>.</>
            : <>Procurador: o certificado do escritório, com procuração eletrônica desta empresa para o serviço NFS-e no Portal da Receita.</>}
        </span>
      </label>
      {envia && (
        <>
          <label>Arquivo .pfx<input name="cert_arquivo" type="file" accept=".pfx,.p12" required /></label>
          <label>Senha do certificado<input name="cert_senha" type="password" autoComplete="off" required /></label>
          <p className="suave largo" style={{ margin: 0 }}>
            {escolha === "responsavel"
              ? "Responsável legal não precisa de procuração: basta constar no cadastro do CNPJ da empresa na Receita."
              : "O e-CNPJ precisa ser desta empresa (o da matriz também serve para as filiais)."}
          </p>
        </>
      )}
    </fieldset>
  );
}
