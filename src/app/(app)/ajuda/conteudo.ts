/* Manual da Ajuda: começou do Claude Doc "Primeiros passos" (01/12/2026) e cresce aqui, uma seção por funcionalidade. */
/* Telas com dados fictícios. Texto fixo nosso (sem nada vindo do usuário), mostrado com dangerouslySetInnerHTML. */

export type Secao = { id: string; titulo: string; html: string };

const INTRO = "<p>Este manual leva você do pedido de acesso até a primeira nota emitida, a importação pelo ADN, a escolha do certificado (da empresa, do responsável legal ou de procurador), a repetição das notas do mês anterior e o download das notas em lote. As telas mostradas usam dados fictícios.</p>";

/** Passos 1 a 9 (manual original) e as Dúvidas comuns. */
const BASE: Record<string, Secao> = {
  s1: { id: "s1", titulo: "Antes de começar", html: "<p>Tenha em mãos o seu e-mail, o certificado digital <strong>A1</strong> (arquivo .pfx) de cada empresa e a senha dele. O Teu Emissor funciona no navegador, em <strong>www.teuemissor.com.br</strong>, sem instalar nada.</p><p>O caminho completo, na ordem em que você vai fazer:</p><ol><li>Pedir o acesso, criar a senha e entrar.</li><li>Conhecer o Painel inicial do escritório.</li><li>Cadastrar a empresa (pelo certificado A1).</li><li>Abrir a empresa para trabalhar nela.</li><li>Importar as notas do ADN da Receita.</li><li>Emitir a primeira nota.</li><li>Enviar a nota ao tomador por e-mail ou WhatsApp.</li><li>Repetir as notas do mês anterior no mês seguinte.</li><li>Baixar as notas em lote e ver os relatórios.</li></ol><p>Depois do básico, o manual explica as outras funções, uma por passo: agendar notas que se repetem todo mês (10), mandar o boleto junto com a nota (11), importar uma planilha de clientes (12), empresa que já está em outro escritório (13), faturamento assinado digitalmente (14), os módulos TEU DAS e TEU BUSCA ADN (15), falar com o suporte (16), mais de uma pessoa no escritório (17) e empresas do Lucro Presumido ou do Lucro Real (19).</p><p>O vídeo no alto desta página mostra esse mesmo caminho, tela por tela.</p><p><strong>Escritório ou empresário?</strong> O escritório contábil vê todas as empresas da carteira e entra sempre pelo Painel inicial. O empresário vê só a própria empresa e já entra no Painel dela; os passos 2 e 4 não se aplicam a ele.</p>" },
  s2: { id: "s2", titulo: "1. Pedir e receber o acesso", html: "<p>O acesso é liberado por pedido: você pede e já cria a sua senha, a equipe do Teu Emissor confere e libera, e você recebe um e-mail avisando que já pode entrar.</p><h4>Pedir o acesso</h4><ol><li>Abra www.teuemissor.com.br e clique em <strong>Pedir acesso</strong>, embaixo do botão Entrar.</li><li>Serve tanto para escritório contábil (emite para várias empresas) quanto para empresário (emite para a própria empresa).</li><li>Preencha o nome do escritório ou da empresa, o CNPJ ou CPF (opcional), o seu nome, o e-mail e o telefone ou WhatsApp. Em Crie uma senha e Repita a senha, digite a sua senha (mínimo de 8 caracteres).</li><li>Clique em <strong>Pedir acesso</strong>. Aparece a mensagem <strong>Pedido recebido</strong>.</li></ol><figure><img src=\"/ajuda/m02-pedir-acesso.png\" alt=\"Tela Pedir acesso, já com a criação da senha\" loading=\"lazy\"><figcaption>Tela Pedir acesso, já com a criação da senha</figcaption></figure><h4>Esperar a liberação</h4><ul><li>Quando o acesso for liberado, você recebe um <strong>e-mail</strong> e já entra com o seu e-mail e a senha que criou no pedido.</li><li>Se tentar entrar antes, aparece o aviso de que o pedido ainda está <strong>aguardando liberação</strong>. É só esperar o e-mail.</li><li>Se você foi cadastrado direto pela equipe, sem pedido, recebe por e-mail (ou WhatsApp) um <strong>link para criar a senha</strong>: abra, digite a senha duas vezes e clique em <strong>Criar senha e entrar</strong>. Esse link vale uma vez só.</li></ul><h4>Entrar e sair</h4><ul><li>Para entrar, use o <strong>e-mail</strong> e a <strong>senha</strong> na tela de entrada e clique em <strong>Entrar</strong>.</li><li>Depois de <strong>3 senhas erradas</strong>, o acesso fica bloqueado por <strong>15 minutos</strong>. Espere e tente de novo.</li><li>Para sair, clique em <strong>Sair</strong>, no canto de baixo do menu, embaixo do seu nome.</li></ul><figure><img src=\"/ajuda/m01-entrar.png\" alt=\"Tela de entrada do Teu Emissor\" loading=\"lazy\"><figcaption>Tela de entrada do Teu Emissor</figcaption></figure>" },
  s3: { id: "s3", titulo: "2. Painel inicial do escritório", html: "<p>O escritório entra sempre pela tela <strong>Empresas</strong>, a visão de todas as empresas da carteira na competência do mês. Nela você encontra:</p><ul><li><strong>Abrir uma empresa</strong>: a busca por nome ou CNPJ para começar a trabalhar numa empresa (passo 4).</li><li><strong>Faturado no mês</strong> e os contadores de notas <strong>Autorizadas</strong>, <strong>Na fila ou enviando</strong> e <strong>Rejeitadas</strong>. Clique num contador para ver a lista dessas notas.</li><li><strong>Resumo por empresa</strong>: uma linha por empresa, com as notas do mês, as barrinhas do faturamento dos últimos 6 meses e o botão <strong>Abrir</strong>.</li><li><strong>Precisa de atenção</strong>: as notas rejeitadas que precisam de correção.</li><li><strong>Avisos</strong>: certificado perto de vencer e outros recados do sistema.</li></ul><figure><img src=\"/ajuda/m03-painel-inicial.png\" alt=\"Painel inicial do escritório, com todas as empresas\" loading=\"lazy\"><figcaption>Painel inicial do escritório, com todas as empresas</figcaption></figure><p>No menu da esquerda, o grupo <strong>Escritório</strong> tem:</p><div class=\"tabela\"><table><tbody><tr><th>Item do menu</th><th>Para que serve</th></tr><tr><td>Painel inicial</td><td>Volta para esta tela e fecha a empresa aberta</td></tr><tr><td>Gerenciar empresas</td><td>Lista todas as empresas, inclusive as desativadas, com Cadastro e Desativar</td></tr><tr><td>Relatórios</td><td>Relatórios de todas as empresas, como o Resumo da carteira</td></tr><tr><td>Pedidos de assinatura</td><td>Pedidos de faturamento assinado feitos pelos clientes, para aprovar (passo 14)</td></tr><tr><td>Agendar notas</td><td>Acompanhar as notas agendadas de todas as empresas, em Lista ou Kanban (passo 10)</td></tr><tr><td>Cadastro do contador</td><td>Nome, CRC e certificado do contador que assina o faturamento (passo 14)</td></tr><tr><td>Avisos</td><td>Todos os avisos do sistema</td></tr><tr><td>Municípios</td><td>Municípios aderentes à NFS-e Nacional</td></tr></tbody></table></div>" },
  s4: { id: "s4", titulo: "3. Cadastrar a empresa", html: "<p>O jeito mais rápido é pelo certificado A1: o sistema lê CNPJ e razão social do certificado e busca município e regime na consulta pública do CNPJ.</p><h4>Pelo certificado (recomendado)</h4><ol><li>Na tela Empresas, clique em <strong>+ Cadastrar empresa</strong>.</li><li>Em <strong>Cadastrar pelo certificado</strong>, escolha o arquivo <strong>.pfx</strong> da empresa e digite a <strong>senha do certificado</strong>.</li><li>Clique em <strong>Ler certificado</strong>.</li><li>Confira os dados que aparecem: regime, município, inscrição municipal, e-mail, telefone e <strong>alíquota do Simples</strong>.</li><li>Clique em <strong>Gravar empresa e certificado</strong>. O certificado já fica guardado, protegido, para emitir e para buscar notas no ADN.</li></ol><figure><img src=\"/ajuda/m04-cadastrar-empresa.png\" alt=\"Cadastrar empresa pelo certificado A1\" loading=\"lazy\"><figcaption>Cadastrar empresa pelo certificado A1</figcaption></figure><h4>À mão (sem o certificado agora)</h4><p>Use <strong>Cadastrar à mão</strong>, na mesma tela. Digite o CNPJ: os dados públicos vêm sozinhos. Confira e clique em <strong>Cadastrar</strong>. Depois envie o certificado em <strong>Cadastro da empresa</strong>, porque sem ele a empresa não emite nem busca notas no ADN.</p><h4>Campos que merecem atenção</h4><div class=\"tabela\"><table><tbody><tr><th>Campo</th><th>O que colocar</th></tr><tr><td>Regime</td><td>Simples Nacional — ME, Simples Nacional — EPP, MEI, Regime Normal — Lucro Presumido ou Regime Normal — Lucro Real (veja o passo 19)</td></tr><tr><td>Série da DPS</td><td>Deixe <strong>900</strong>, a menos que o seu suporte oriente outra</td></tr><tr><td>Alíquota do Simples (%)</td><td>Para ME e EPP: a alíquota efetiva do mês (ex.: 6,00). Sai na nota como percentual aproximado de tributos</td></tr><tr><td>Regime do ISS</td><td><strong>Normal</strong> para a maioria. <strong>ISS fixo</strong> só para sociedade de profissionais: a nota sai sem alíquota e sem ISS retido</td></tr><tr><td>IBS/CBS no Simples (2027)</td><td>Deixe o padrão. Só vai na nota quando a Receita liberar os campos novos</td></tr></tbody></table></div><h4>Depois de cadastrar, em Cadastro da empresa</h4><ul><li><strong>Certificado </strong><strong>para emitir</strong>: mostra com qual certificado a empresa emite, o titular e a validade. Dá para usar o e-CPF do responsável legal ou um certificado de procurador (veja logo abaixo).</li><li><strong>Logo no PDF da nota</strong>: envie uma imagem PNG ou JPG de até 500 KB, de preferência horizontal e com fundo transparente. Sem logo, o PDF sai só com a logomarca da NFS-e.</li><li><strong>Usuários da empresa</strong>: para o cliente emitir sozinho, crie um usuário com nome, e-mail e perfil (<strong>Usuário</strong> emite; <strong>Administrador</strong> também cancela e cria usuários). A pessoa recebe um e-mail com o botão <strong>Criar minha senha</strong> (o link vale 24 horas, uma vez só). Se não chegar (olhe o spam) ou vencer, clique em <strong>Enviar link de senha</strong> ao lado do nome: sai um link novo, que também aparece na tela para mandar pelo WhatsApp. Para mudar os dados ou o perfil de alguém já salvo, veja <strong>Mudar um usuário da empresa</strong>, logo abaixo.</li><li><strong>Desativar ou excluir</strong>: a empresa desativada sai das listas e da busca no ADN, mas notas e cadastros ficam guardados. Só dá para excluir de vez a empresa que nunca teve nota.</li></ul><h3>Mudar um usuário da empresa</h3><p>Quem pode: o administrador do escritório e o usuário <strong>Administrador</strong> da própria empresa.</p><ol><li>Abra a empresa e clique em <strong>Cadastro da empresa</strong>.</li><li>Em <strong>Usuários da empresa</strong>, clique em <strong>Editar</strong> ao lado do nome.</li><li>Mude o que precisar: <strong>Nome</strong>, <strong>E-mail</strong>, <strong>Perfil</strong> (Usuário ou Administrador) ou <strong>Acesso</strong> (Ativo ou Desativado).</li><li>Clique em <strong>Salvar alterações</strong>.</li></ol><p>O perfil novo vale na hora: se a pessoa estiver com o sistema aberto, basta atualizar a página. Se mudar o e-mail, ela passa a entrar com o e-mail novo e a mesma senha; se ainda não tinha criado a senha, recebe um link novo. Quem é desativado deixa de entrar, mas tudo o que fez continua guardado, e dá para reativar depois. No próprio cadastro, cada um muda só o nome.</p><h3>Com qual certificado a empresa emite</h3><p>Em <strong>Cadastro da empresa</strong>, no quadro <strong>Certificado para emitir</strong>, você escolhe o certificado que a empresa usa para emitir, cancelar e buscar notas no ADN. São três opções:</p><div class=\"tabela\"><table><tbody><tr><th>Opção</th><th>Quando usar</th><th>Precisa de procuração?</th></tr><tr><td>e-CNPJ da própria empresa</td><td>A empresa tem o certificado dela. O e-CNPJ da matriz também serve para as filiais</td><td>Não</td></tr><tr><td>e-CPF do responsável legal ou sócio</td><td>A empresa não tem e-CNPJ, mas o responsável legal tem e-CPF</td><td>Não, basta ele constar no cadastro do CNPJ na Receita</td></tr><tr><td>Certificado de procurador</td><td>O escritório emite por várias empresas com o próprio certificado</td><td>Sim, procuração eletrônica no Portal da Receita</td></tr></tbody></table></div><h4>Enviar o e-CPF do responsável legal</h4><ol><li>Abra a empresa e clique em <strong>Cadastro da empresa</strong>.</li><li>Em <strong>Enviar certificado próprio</strong>, no campo <strong>De quem é o certificado</strong>, escolha <strong>Do responsável legal ou sócio (e-CPF)</strong>.</li><li>Escolha o arquivo .pfx, digite a senha e clique em <strong>Enviar certificado</strong>. O quadro passa a mostrar &quot;Emite com o certificado do responsável legal&quot;.</li></ol><figure><img src=\"/ajuda/m12-certificado.png\" alt=\"Quadro Certificado para emitir de uma empresa que emite com o e-CPF do responsável legal\" loading=\"lazy\"><figcaption>Quadro Certificado para emitir de uma empresa que emite com o e-CPF do responsável legal</figcaption></figure><h4>Usar um certificado de procurador</h4><ol><li>A empresa dá a procuração eletrônica para o escritório no Portal de Serviços da Receita (Controle de Acesso › Nova autorização), marcando o serviço da NFS-e. O escritório confirma a procuração no mesmo portal.</li><li>No Teu Emissor, em <strong>Empresas › Certificados de procurador</strong> (ou pelo link no quadro Certificado para emitir), envie uma vez o certificado A1 do escritório: nome para reconhecer, arquivo .pfx e senha, e clique em <strong>Guardar certificado</strong>.</li><li>Em cada empresa, no campo <strong>Emitir, cancelar e buscar no ADN com</strong>, escolha o procurador e clique em <strong>Usar este certificado</strong>.</li></ol><figure><img src=\"/ajuda/m13-procuradores.png\" alt=\"Tela Certificados de procurador, com Como funciona, Certificados guardados e o envio do certificado\" loading=\"lazy\"><figcaption>Tela Certificados de procurador, com Como funciona, Certificados guardados e o envio do certificado</figcaption></figure><p>A nota continua saindo no nome e no CNPJ da empresa; só muda quem assina. Na lista <strong>Certificados guardados</strong> você vê quais empresas emitem com cada certificado. Sem procuração válida, a Receita recusa o envio e a nota fica rejeitada.</p>" },
  s5: { id: "s5", titulo: "4. Abrir uma empresa", html: "<p>Para trabalhar numa empresa, você a abre. A partir daí, tudo o que você faz vale só para ela.</p><ol><li>No Painel inicial, digite parte do nome ou do CNPJ em <strong>Abrir uma empresa</strong>.</li><li>Clique na empresa na lista (ou em <strong>Abrir</strong>, no Resumo por empresa).</li><li>Abre o <strong>Painel</strong> da empresa, e no alto do menu aparece <strong>Trabalhando em</strong> com o nome e o CNPJ dela.</li></ol><figure><img src=\"/ajuda/m05-painel-empresa.png\" alt=\"Painel da empresa aberta, com o menu Empresa aberta\" loading=\"lazy\"><figcaption>Painel da empresa aberta, com o menu Empresa aberta</figcaption></figure><p>O menu passa a mostrar o grupo <strong>Empresa aberta</strong>:</p><div class=\"tabela\"><table><tbody><tr><th>Item do menu</th><th>O que tem lá</th></tr><tr><td>Painel</td><td>Faturado no mês, gráfico de 6 meses, últimas notas, atalhos para emitir com um serviço e o certificado</td></tr><tr><td>Notas</td><td>Todas as notas da empresa, com filtro por situação e competência, e os botões Repetir mês anterior, Importar planilha e Vincular boletos</td></tr><tr><td>Nova nota</td><td>Emissão de uma nota (passo 6)</td></tr><tr><td>Agendar notas</td><td>Notas que saem sozinhas todo mês, com boleto se quiser (passos 10 e 11)</td></tr><tr><td>Tomadores (clientes)</td><td>Cadastro de clientes: lista, busca e Cadastrar novo</td></tr><tr><td>Serviços</td><td>Serviços da empresa, com código, descrição e valor padrão</td></tr><tr><td>Importar</td><td>Busca no ADN, planilha, XML avulso e repetir o mês anterior (passo 5)</td></tr><tr><td>Baixar em lote</td><td>ZIP com os XMLs por competência (passo 8)</td></tr><tr><td>Relatórios</td><td>Os relatórios da empresa, em PDF e Excel</td></tr><tr><td>Cadastro da empresa</td><td>Dados fiscais, certificado, logo, usuários</td></tr></tbody></table></div><p><strong>Trocar de empresa</strong>: digite o nome ou o CNPJ na caixa <strong>Trocar de empresa</strong>, no alto do menu, e clique na outra empresa. Para voltar à visão de todas, clique em <strong>Painel inicial</strong>, no grupo Escritório.</p>" },
  s6: { id: "s6", titulo: "5. Importar as notas do ADN", html: "<p>O ADN (Ambiente de Dados Nacional) é onde a Receita guarda todas as NFS-e. O Teu Emissor busca lá, com o certificado da empresa, as notas que ela <strong>prestou</strong> e as que ela <strong>tomou</strong>.</p><ol><li>Com a empresa aberta, clique em <strong>Importar</strong> no menu.</li><li>Na faixa azul <strong>Buscar notas no ADN da Receita</strong>, clique em <strong>Buscar agora</strong>.</li><li>A tela mostra o andamento da busca (Buscando, Na fila, concluído). Quando termina, os quadros mostram quantas prestadas e tomadas foram guardadas no mês, a hora da última busca e a validade do certificado.</li><li>As notas aparecem em <strong>Últimas notas guardadas</strong>. Para ver todas, clique em <strong>Ver todas em Notas</strong>.</li></ol><figure><img src=\"/ajuda/m06-importar.png\" alt=\"Tela Importar, com a busca no ADN e as notas guardadas\" loading=\"lazy\"><figcaption>Tela Importar, com a busca no ADN e as notas guardadas</figcaption></figure><p>Você não precisa repetir isso todo dia: a busca roda sozinha <strong>todo dia às 6h</strong>.</p><h4>O que acontece com cada tipo</h4><ul><li><strong>Prestada</strong>: vira modelo. Os tomadores e serviços dela entram nos cadastros da empresa, com a etiqueta <strong>ADN</strong>. O botão <strong>Usar como modelo</strong> abre uma Nova nota já preenchida com ela.</li><li><strong>Tomada</strong>: fica guardada para o lote e para o relatório de notas tomadas. O botão <strong>Baixar XML</strong> baixa o arquivo.</li></ul><h4>Outras formas de trazer notas (mesma tela)</h4><div class=\"tabela\"><table><tbody><tr><th>Quadro</th><th>Quando usar</th></tr><tr><td>Planilha de clientes</td><td>Lista com CPF ou CNPJ, nome, e-mail e valor (ex.: mensalidades). Pode vir de outro sistema, com esses títulos na primeira linha. Passo a passo completo no passo 12</td></tr><tr><td>Planilha completa</td><td>Emitir várias notas de uma vez: até 30 por arquivo .xlsx ou .csv, no <strong>modelo completo</strong> (link no quadro), com código do serviço e retenções por linha. Cada linha vira uma nota na fila</td></tr><tr><td>XML avulso</td><td>Você tem o XML de uma NFS-e e quer usá-la como modelo para a próxima</td></tr><tr><td>Repetir o mês anterior</td><td>Clientes que pagam todo mês: o botão Abrir Repetir mês anterior leva à tela de repetição (passo 8)</td></tr></tbody></table></div><p>Sem certificado A1 guardado, a busca no ADN não roda. A tela mostra o aviso e o link <strong>Enviar certificado</strong>.</p>" },
  s7: { id: "s7", titulo: "6. Emitir a nota", html: "<p>A Nova nota segue a ordem <strong>empresa → tomador → serviço</strong>. Com a empresa aberta, ela já vem escolhida no passo 1.</p><ol><li>Clique em <strong>Nova nota</strong> no menu (ou em <strong>+ Nova nota</strong>, no Painel).</li><li>Em <strong>2 Tomador</strong>, clique no cliente na lista ou digite o nome ou o CPF/CNPJ para buscar. Não achou? Clique em <strong>+ Cadastrar novo tomador</strong>: digite o CNPJ e clique em <strong>Buscar os dados na Receita</strong> para preencher o resto.</li><li>Em <strong>3 Serviço</strong>, clique no serviço ou digite o código (ex.: 17.01) ou o nome. Não achou? Clique em <strong>+ Cadastrar novo serviço</strong>.</li><li>Aparece <strong>Dados da nota</strong>, já preenchido com o que está no cadastro. Confira e ajuste se precisar:<ul><li><strong>Descrição do serviço</strong>, <strong>Valor (R$)</strong> e <strong>Competência</strong> (mês do serviço).</li><li><strong>ISS retido pelo tomador</strong>: marque só se o cliente retém o ISS, e informe a alíquota.</li><li><strong>Retenções federais</strong> (INSS, IRRF, CSLL, PIS, COFINS): preencha o percentual só do que o tomador retém. Deixe vazio o que não for retido.</li><li><strong>Desconto incondicional (R$)</strong>: desconto dado na hora, sem condição. Ele diminui a base do ISS e das retenções. <strong>Desconto condicional (R$)</strong>: desconto que depende de uma condição, como pagar até o vencimento; só diminui o valor líquido. Deixe vazio se não houver. Ao usar uma nota antiga como modelo (ou Repetir mês anterior), os descontos dela já vêm preenchidos e aparecem no PDF.</li></ul></li><li>Confira o quadro <strong>Resumo</strong>, à direita: empresa, tomador, serviço, ISS e valor líquido.</li><li>Clique em <strong>Emitir</strong>. Se ainda não quiser emitir, use <strong>Salvar rascunho</strong>.</li></ol><figure><img src=\"/ajuda/m07-nova-nota.png\" alt=\"Nova nota: empresa, tomador e serviço\" loading=\"lazy\"><figcaption>Nova nota: empresa, tomador e serviço</figcaption></figure><h4>Acompanhar a resposta da Receita</h4><p>Depois de clicar em Emitir, abre a tela da nota com a situação <strong>Na fila</strong>. Ela atualiza sozinha; em geral a Receita responde em poucos segundos.</p><div class=\"tabela\"><table><tbody><tr><th>Situação</th><th>O que significa</th><th>O que fazer</th></tr><tr><td>Na fila / Enviando</td><td>A nota está indo para a Receita</td><td>Esperar. Pode sair da tela; ela continua</td></tr><tr><td>Autorizada</td><td>A NFS-e foi emitida e tem número</td><td>Baixar o PDF e enviar ao tomador (passo 7)</td></tr><tr><td>Rejeitada</td><td>A Receita recusou e diz o motivo</td><td>Ler o motivo, clicar em <strong>Corrigir e reenviar</strong>, ajustar e emitir de novo</td></tr><tr><td>Rascunho</td><td>Salva, mas ainda não enviada</td><td>Abrir e clicar em <strong>Emitir este rascunho</strong>, ou <strong>Excluir rascunho</strong></td></tr></tbody></table></div><p><strong>Aviso de nota repetida</strong>: se já existe uma nota igual (mesmo tomador, valor e competência), o sistema avisa no fim do formulário. Confira; se for mesmo outra nota, clique em <strong>Sim, emitir mesmo assim</strong>.</p><p><strong>Atalhos</strong>: no Painel, <strong>Emitir com um serviço</strong> abre a Nova nota já com o serviço escolhido. Na tela de uma nota, <strong>Emitir outra igual</strong> copia tudo para uma nota nova.</p>" },
  s8: { id: "s8", titulo: "7. Depois de autorizada: PDF, envio, substituição e cancelamento", html: "<p>Na tela da nota autorizada aparecem o número da NFS-e, a hora da autorização e a <strong>chave de acesso</strong>. Logo depois o sistema gera o PDF (DANFSe), com a logo da empresa se ela tiver uma.</p><p><strong>Baixar</strong>: use <strong>Baixar DANFSe</strong> para o PDF e <strong>XML autorizado</strong> para o XML.</p><figure><img src=\"/ajuda/m08-nota-autorizada.png\" alt=\"Nota autorizada, com PDF, XML e envio ao tomador\" loading=\"lazy\"><figcaption>Nota autorizada, com PDF, XML e envio ao tomador</figcaption></figure><h4>Enviar ao tomador</h4><ul><li><strong>Por e-mail</strong>: o campo <strong>Para</strong> já vem com o e-mail do cadastro do tomador. Escreva uma mensagem, se quiser, e clique em <strong>Enviar por e-mail</strong>. O e-mail leva o PDF e o XML anexados e um botão para baixar.</li><li><strong>Por WhatsApp</strong>: digite o <strong>celular com DDD</strong> e clique em <strong>Abrir no WhatsApp</strong>. O WhatsApp abre com a mensagem pronta e um link para baixar o PDF e o XML, válido por <strong>7 dias</strong>. É só apertar enviar.</li></ul><p>As aberturas do link e os downloads ficam registrados embaixo, na mesma tela.</p><p><strong>Substituir</strong> (corrigir uma nota já autorizada): clique em <strong>Substituir</strong>. Abre uma Nova nota com os dados da original. Ajuste, escolha o <strong>motivo da substituição</strong>, explique em pelo menos 15 caracteres e emita. A nota antiga fica como <strong>Substituída</strong>.</p><p><strong>Cancelar</strong>: no fim da tela, em <strong>Cancelar esta nota</strong>, escolha o código (<strong>1 · Erro na emissão</strong>, <strong>2 · Serviço não prestado</strong> ou <strong>9 · Outros</strong>), escreva o motivo (mínimo 15 caracteres) e clique em <strong>Cancelar nota na Receita</strong>. Atenção: o cancelamento vai para a Receita e <strong>não pode ser desfeito</strong>. Depois aparece o botão <strong>XML do evento</strong>.</p>" },
  s9: { id: "s9", titulo: "8. Repetir o mês anterior", html: "<p>Para clientes que recebem nota todo mês, o Teu Emissor copia as notas do mês anterior como rascunhos do mês novo. Nada vai para a Receita sem você mandar.</p><ol><li>Com a empresa aberta, clique em <strong>Notas</strong> e depois em <strong>↻ Repetir mês anterior</strong> (ou, no Importar, em <strong>Abrir Repetir mês anterior</strong>).</li><li>Em <strong>Competência nova</strong> já vem o mês atual. Para outro mês, escolha e clique em <strong>Trocar</strong>.</li><li>No quadro <strong>1. Escolher as notas</strong>, aparecem as notas autorizadas do mês anterior, emitidas aqui ou importadas do ADN. Canceladas e substituídas não aparecem. Marque as que quer repetir.</li><li>Muitas notas? Use a caixa <strong>Pesquisar</strong>, acima da lista: digite parte do nome do tomador, o CPF/CNPJ, o código do serviço ou uma palavra da descrição, e a lista mostra só as que combinam. A lista vem em <strong>ordem alfabética pelo tomador</strong>. Para ordenar por outra coluna, clique no título dela (<strong>Serviço</strong>, <strong>Descrição</strong>, <strong>Valor</strong> ou <strong>Origem</strong>); clicando de novo, a ordem inverte (▲ de A a Z ou do menor valor, ▼ ao contrário).</li><li>A pesquisa só esconde linhas: as notas marcadas que ficaram escondidas <strong>continuam marcadas</strong> e vão junto ao criar os rascunhos. Um aviso amarelo diz quantas são, e o rodapé mostra o total marcado. A caixa do cabeçalho marca ou desmarca só as que aparecem. Clique em <strong>Limpar pesquisa</strong> para ver todas de novo.</li><li>Clique em <strong>Criar N rascunhos</strong>. Uma nota que já foi repetida no mês novo aparece com o aviso &quot;já repetida&quot; e não pode ser marcada de novo.</li><li>No quadro <strong>2. Conferir e emitir</strong>, confira cada rascunho. <strong>Editar</strong> abre uma janela para ajustar tomador, serviço, competência, valor, descontos, descrição, ISS retido e retenções. <strong>Apagar</strong> tira o rascunho.</li><li>Marque as notas (ou todas, na caixa do cabeçalho) e clique em <strong>Emitir N notas</strong>. O sistema pede confirmação: clique em <strong>Sim, emitir</strong> e elas vão para a Receita.</li></ol><figure><img src=\"/ajuda/m15-repetir-escolher.png\" alt=\"Passo 1: notas de outubro marcadas para repetir em novembro\" loading=\"lazy\"><figcaption>Passo 1: notas de outubro marcadas para repetir em novembro</figcaption></figure><figure><img src=\"/ajuda/m16-repetir-conferir.png\" alt=\"Passo 2: rascunhos a conferir, com Editar, Apagar e Emitir\" loading=\"lazy\"><figcaption>Passo 2: rascunhos a conferir, com Editar, Apagar e Emitir</figcaption></figure><p>As notas enviadas seguem como qualquer outra: acompanhe a situação em <strong>Notas</strong> (passo 6).</p><p><strong>Quer que essas notas saiam sozinhas nos próximos meses?</strong> Em vez de emitir, marque os rascunhos e use o quadro <strong>Ou agendar as marcadas para todo mês</strong> no fim da tela (dia, horário, primeiro mês e e-mail ao cliente) e clique em <strong>Agendar</strong>. Em <strong>Agendar notas</strong> tem também o botão <strong>Repetir mês anterior e agendar</strong>, que abre esta mesma tela. Veja o passo 10.</p>" },
  s10: { id: "s10", titulo: "9. Baixar notas em lote e relatórios", html: "<p><strong>Baixar em lote</strong> junta num arquivo ZIP os XMLs da empresa, prontos para importar no sistema contábil.</p><ol><li>Com a empresa aberta, clique em <strong>Baixar em lote</strong>. A tela já abre no mês anterior.</li><li>Escolha a <strong>Competência de</strong> e o <strong>até</strong>. Deixe em branco para pegar todos os meses.</li><li>Em <strong>Notas</strong>, escolha <strong>Prestadas e tomadas</strong>, só prestadas ou só tomadas.</li><li>Marque <strong>Incluir os PDFs (DANFSe)</strong> se quiser os PDFs também.</li><li>Clique em <strong>Ver notas</strong>. Aparece quantas prestadas e tomadas entram, com o total em reais.</li><li>Clique em <strong>Baixar ZIP</strong>.</li></ol><p>O ZIP traz as pastas <strong>prestadas</strong> e <strong>tomadas</strong> com os XMLs, a pasta <strong>eventos</strong> com os XMLs de cancelamento e a planilha <strong>resumo.csv</strong> para conferir no Excel. As tomadas só aparecem depois da busca no ADN (passo 5).</p><figure><img src=\"/ajuda/m09-baixar-lote.png\" alt=\"Baixar notas em lote\" loading=\"lazy\"><figcaption>Baixar notas em lote</figcaption></figure><p><strong>Relatórios</strong>: todos saem na tela, em <strong>PDF</strong> e em <strong>Excel</strong> (botões <strong>Baixar PDF</strong> e <strong>Baixar Excel</strong>).</p><div class=\"tabela\"><table><tbody><tr><th>Relatório</th><th>O que mostra</th></tr><tr><td>1. Notas emitidas</td><td>Todas as NFS-e do período, com tomador, serviço, valor, ISS, ISS retido, retenções federais e situação. Canceladas aparecem na lista mas ficam fora dos totais</td></tr><tr><td>2. Faturamento mensal</td><td>Soma mês a mês, acumulado do ano, RBT12 e o limite do Simples. Notas canceladas não entram</td></tr><tr><td>3. ISS e retenções</td><td>Receita por município, separando ISS no DAS de ISS retido pelo tomador</td></tr><tr><td>4. Notas tomadas (ADN)</td><td>Notas em que a empresa contratou o serviço</td></tr><tr><td>5. Canceladas, substituídas e rejeitadas</td><td>O que saiu do caminho normal, com motivo, quem fez e quando</td></tr><tr><td>6. Resumo da carteira</td><td>Só para o escritório: uma linha por empresa, com faturamento, RBT12, pendências e vencimento do certificado</td></tr></tbody></table></div><figure><img src=\"/ajuda/m10-relatorios.png\" alt=\"Tela de Relatórios\" loading=\"lazy\"><figcaption>Tela de Relatórios</figcaption></figure>" },
  s11: { id: "s11", titulo: "Dúvidas comuns", html: "<div class=\"tabela\"><table><tbody><tr><th>Problema</th><th>O que fazer</th></tr><tr><td>Não consigo entrar</td><td>Confira o e-mail e a senha. Depois de 3 senhas erradas, espere 15 minutos</td></tr><tr><td>Esqueci a senha ou o link venceu</td><td>Na tela de entrada, clique em Esqueci a senha e digite o seu e-mail. Chega um link novo para criar a senha</td></tr><tr><td>O menu não mostra Notas, Nova nota, Importar</td><td>Nenhuma empresa está aberta. Abra uma no Painel inicial (passo 4)</td></tr><tr><td>Buscar agora não aparece no Importar</td><td>A empresa está sem certificado A1. Envie em Cadastro da empresa</td></tr><tr><td>A nota ficou muito tempo Na fila</td><td>A Receita pode estar lenta. A nota continua na fila e o sistema tenta de novo sozinho; volte em alguns minutos</td></tr><tr><td>A nota foi rejeitada</td><td>Leia o motivo na tela da nota, clique em Corrigir e reenviar, ajuste e emita de novo</td></tr><tr><td>Rejeitada com E0370 (falta a obra)</td><td>Clique em Corrigir e reenviar e preencha Dados da obra: CNO ou endereço da obra (passo 22)</td></tr><tr><td>Apareceu “nota repetida”</td><td>Já existe nota igual. Se for outra nota de verdade, clique em Sim, emitir mesmo assim</td></tr><tr><td>O tomador não está na lista</td><td>Na Nova nota, clique em + Cadastrar novo tomador, ou rode a busca no ADN para trazer os clientes das notas antigas</td></tr><tr><td>Emiti com erro</td><td>Use Substituir para corrigir, ou Cancelar se o serviço não foi prestado</td></tr><tr><td>As tomadas não aparecem no lote</td><td>Rode Buscar agora no Importar; as tomadas vêm do ADN</td></tr><tr><td>Aparece aviso de acesso sem emissão</td><td>A conta está suspensa ou a cortesia terminou. Fale com o suporte no WhatsApp (55) 99922-9619 (passo 16)</td></tr><tr><td>Diz que a mensalidade está em atraso</td><td>Clique em Pagar agora no aviso do alto da tela. A emissão volta sozinha quando o pagamento cair (passo 23)</td></tr><tr><td>Nota rejeitada por falta de procuração</td><td>A empresa precisa dar procuração eletrônica ao escritório no Portal da Receita, com o serviço da NFS-e, e o escritório precisa confirmar. Ou troque para o certificado da empresa ou do responsável legal em Cadastro da empresa</td></tr><tr><td>Repetir mês anterior não mostra notas</td><td>Não há nota autorizada no mês anterior. Se a empresa emitiu por outro sistema, rode Buscar agora no Importar e volte</td></tr><tr><td>A nota agendada não saiu</td><td>Abra Agendar notas: a linha em vermelho diz o motivo. Corrija (cliente, serviço ou certificado) e use Detalhes › Emitir agora. Agendamento Pausado não emite</td></tr><tr><td>O boleto ficou em Boletos para conferir</td><td>A coluna Por que não ligou diz o motivo (pagador não encontrado, valor diferente, PDF escaneado). Escolha a nota em Ligar a e clique em Ligar, ou Descartar se o boleto não é deste mês</td></tr><tr><td>O e-mail da nota agendada saiu sem o boleto</td><td>O boleto não foi anexado em 3 dias. Anexe o boleto na tela da nota e mande de novo pelo botão Enviar por e-mail</td></tr><tr><td>Ao cadastrar a empresa, avisou que ela já está em outro escritório</td><td>Pode seguir: o outro escritório é avisado e tem 5 dias para liberar ou contestar (passo 13)</td></tr><tr><td>A planilha de clientes deu erro numa linha</td><td>A tela mostra a linha e o campo. Corrija na planilha e clique em Ler de novo, ou importe sem aquela linha</td></tr></tbody></table></div>" },
};

/*
 * Passos 10 em diante: uma seção por funcionalidade nova (pedido do José, 07/12/2026: toda funcionalidade nova
 * entra no ar com o passo a passo aqui). Para acrescentar: crie a seção abaixo com um id que nunca mude, ponha-a
 * em SECOES e aponte a novidade dela (src/lib/novidades/lista.ts, campo ajuda) para esse id. O teste
 * tests/unit/ajuda-conteudo.test.ts falha se uma novidade ficar sem passo a passo.
 */
const NOVAS: Secao[] = [
  {
    id: "agendar",
    titulo: "10. Agendar notas que se repetem todo mês",
    html: `<p>Para o cliente que recebe a mesma nota todo mês (honorários, mensalidade, aluguel), você agenda uma vez e o sistema emite sozinho, no dia e horário escolhidos (horário de Brasília), e manda a nota por e-mail ao cliente.</p>
<h4>Agendar uma nota</h4>
<ol>
<li>Abra a empresa e clique em <strong>Agendar notas</strong> no menu.</li>
<li>Clique em <strong>+ Agendar</strong>.</li>
<li>Escolha o <strong>Cliente (tomador)</strong> e o <strong>Serviço</strong>. Se o cliente ou o serviço ainda não existe, cadastre antes em Tomadores ou em Serviços.</li>
<li>Escreva a <strong>Descrição da nota</strong>. Dica: escreva <strong>{mes}</strong> onde quer o mês da nota (ex.: Honorários contábeis referentes a {mes}).</li>
<li>Preencha o <strong>Valor fixo (R$)</strong>, o <strong>Dia do mês</strong> e o <strong>Horário (Brasília)</strong>. Se o cliente tem desconto, preencha <strong>Desconto incondicional (R$)</strong> e/ou <strong>Desconto condicional (R$)</strong>: toda nota do agendamento sai com eles. Ao agendar a partir do Repetir mês anterior, os descontos do rascunho já vão junto.</li>
<li>Em <strong>Primeira nota (mês)</strong>, escolha o mês em que começa. Em <strong>Última nota</strong>, só se o contrato tem fim; deixe vazio para seguir todo mês.</li>
<li>Deixe marcado <strong>Mandar a nota por e-mail ao cliente</strong> para o e-mail sair sozinho depois da nota autorizada (vai para o e-mail do cadastro do cliente).</li>
<li>Se o cliente retém ISS ou tributos federais, abra <strong>ISS retido e retenções</strong> e preencha.</li>
<li>Clique em <strong>Agendar</strong>.</li>
</ol>
<p>Regras: a competência da nota é o mês em que ela sai. Dia 29, 30 ou 31 em mês mais curto: a nota sai no último dia do mês. Mudou o valor ou a descrição? Edite o agendamento: vale para as próximas notas, as já emitidas não mudam. A mesma nota nunca sai duas vezes no mesmo mês.</p>
<h4>Agendar várias de uma vez</h4>
<ul>
<li><strong>Repetir mês anterior e agendar</strong> (botão em Agendar notas): marque as notas do mês passado e, no fim da tela, use <strong>Ou agendar as marcadas para todo mês</strong> (passo 8).</li>
<li><strong>Planilha de clientes</strong>: importe a lista e agende as linhas marcadas (passo 12).</li>
</ul>
<h4>Acompanhar na tela da empresa</h4>
<ol>
<li>Os quadros no alto mostram os <strong>Agendamentos ativos</strong>, a <strong>Próxima emissão</strong>, os que estão <strong>Com problema</strong> e as <strong>Notas geradas</strong> no mês.</li>
<li>Cada agendamento tem uma cor: <strong>Em dia</strong> (verde), <strong>Atenção</strong> (amarelo), <strong>Com erro</strong> (vermelho, com o motivo escrito embaixo) e <strong>Pausado</strong> (cinza).</li>
<li>Clique em <strong>Detalhes</strong> para ver o agendamento e as <strong>Notas deste agendamento</strong> (com o e-mail enviado ou não). Lá estão <strong>Editar agendamento</strong>, <strong>Emitir agora</strong> (cria e emite já a nota do mês, se ela ainda não existe) e <strong>Excluir</strong> (só para agendamento que nunca gerou nota).</li>
<li>Para parar por um tempo, clique em <strong>Pausar</strong>. Para voltar, <strong>Retomar</strong>.</li>
</ol>
<h4>Escritório: todas as empresas num painel (Lista ou Kanban)</h4>
<ol>
<li>No Painel inicial, clique em <strong>Agendar notas</strong> no grupo Escritório do menu (ou, com uma empresa aberta, em <strong>Acompanhar todas as empresas</strong>).</li>
<li>Em <strong>Kanban</strong>, os agendamentos ficam em quatro colunas: <strong>Com erro</strong>, <strong>Atenção</strong>, <strong>Em dia</strong> e <strong>Pausados</strong>. Comece sempre pela coluna Com erro.</li>
<li>Em <strong>Lista</strong>, aparecem as notas <strong>Com problema</strong>, as <strong>Próximas emissões</strong> (escolha 7, 15 ou 31 dias) e as notas agendadas já geradas no mês, com a situação e o e-mail.</li>
<li>Para ver uma empresa só, escolha no filtro e clique em <strong>Filtrar</strong>. O botão <strong>Abrir</strong> leva direto ao agendamento na empresa.</li>
</ol>
<p>Se a Receita estiver fora do ar, a nota fica na fila e o sistema tenta de novo sozinho. Se a Receita recusar a nota por um dado errado, o agendamento fica vermelho e chega um aviso em <strong>Avisos</strong>: corrija o cadastro e use <strong>Emitir agora</strong>.</p>`,
  },
  {
    id: "boletos",
    titulo: "11. Boleto junto com a nota",
    html: `<p>O Teu Emissor não gera boletos: ele junta à nota o PDF do boleto que o cliente já gerou no banco ou no sistema dele. O boleto vai <strong>anexo no e-mail</strong> da nota e também no <strong>link de baixar</strong> (o mesmo do WhatsApp). Há três jeitos de juntar.</p>
<h4>A. Anexar o boleto num agendamento</h4>
<ol>
<li>Abra a empresa, clique em <strong>Agendar notas</strong> e, na linha do cliente, em <strong>Detalhes</strong>.</li>
<li>No quadro <strong>Boletos</strong>, escolha o <strong>PDF do boleto</strong> e o <strong>Mês da nota (competência)</strong>.</li>
<li>Clique em <strong>Anexar boleto</strong>. Ele aparece na lista com valor e vencimento lidos do PDF.</li>
</ol>
<p>A partir daí, o agendamento passa a <strong>esperar o boleto</strong>: depois da nota autorizada, o e-mail espera até <strong>3 dias</strong> pelo boleto do mês. Chegou o boleto, o e-mail sai com ele. Passaram 3 dias sem boleto, o e-mail sai sem ele e chega um aviso em <strong>Avisos</strong>. Para mudar, use o botão <strong>Esperar o boleto</strong> ou <strong>Não esperar o boleto</strong>, no mesmo quadro. Na lista de agendamentos, o selo <strong>boleto MM/AAAA</strong> mostra que o boleto do mês já está anexado, e <strong>falta boleto</strong> mostra que ainda não.</p>
<h4>B. Anexar o boleto numa nota</h4>
<ol>
<li>Abra a nota (em <strong>Notas</strong>, clique nela).</li>
<li>No quadro <strong>Boleto</strong>, escolha o <strong>PDF do boleto</strong> e clique em <strong>Anexar boleto</strong>.</li>
<li>Envie a nota por e-mail ou WhatsApp (passo 7): o boleto vai junto.</li>
</ol>
<p>Anexou o boleto errado? Clique em <strong>Tirar</strong> na linha dele e anexe o certo.</p>
<h4>C. Vincular vários boletos de uma vez</h4>
<ol>
<li>Abra a empresa e clique em <strong>Agendar notas</strong> ou em <strong>Notas</strong>.</li>
<li>Clique em <strong>Vincular boletos</strong>. Abre uma janela.</li>
<li>Em <strong>Boletos (PDFs ou um ZIP)</strong>, escolha todos os PDFs de uma vez (segure Ctrl para marcar vários) ou um arquivo ZIP com eles.</li>
<li>Em <strong>Mês da nota (competência)</strong>, escolha o mês das notas.</li>
<li>Clique em <strong>Vincular boletos</strong>. Para cada arquivo, a tela mostra <strong>Ligado</strong> (achou a nota), <strong>Conferir</strong> (não achou com certeza) ou <strong>Erro</strong>.</li>
</ol>
<p>Como o sistema acha a nota: ele lê no PDF o <strong>CPF ou CNPJ do pagador</strong> e o <strong>valor</strong>, e procura, no mês escolhido, a nota agendada ou avulsa do mesmo cliente com o mesmo valor. O CNPJ da própria empresa (que recebe o boleto) é ignorado. Mandar o mesmo PDF duas vezes não duplica.</p>
<h4>D. Boletos para conferir</h4>
<ol>
<li>Na mesma janela <strong>Vincular boletos</strong>, o quadro <strong>Boletos para conferir</strong> lista os que não foram ligados, com o que foi lido do PDF e a coluna <strong>Por que não ligou</strong> (ex.: não achei o CPF/CNPJ do pagador, valor diferente, mais de uma nota com o mesmo valor).</li>
<li>Clique no nome do arquivo para abrir o PDF e conferir.</li>
<li>Em <strong>Ligar a</strong>, escolha a nota certa do mês (agendada ou avulsa) e clique em <strong>Ligar</strong>.</li>
<li>Se o boleto não é desta empresa ou deste mês, clique em <strong>Descartar</strong>.</li>
</ol>
<p>O botão Vincular boletos mostra quantos estão esperando, por exemplo <strong>Vincular boletos (2 para conferir)</strong>. O quadro <strong>Boletos ligados</strong> mostra os dos últimos 3 meses. Boleto escaneado (foto ou imagem) não dá para ler: ele sempre cai em conferir, e você liga à mão.</p>`,
  },
  {
    id: "planilha-clientes",
    titulo: "12. Importar notas por planilha de clientes",
    html: `<p>Para emitir muitas notas de uma vez a partir de uma lista de clientes (ex.: mensalidades de academia ou escola), inclusive uma planilha tirada de outro sistema.</p>
<h4>Preparar a planilha</h4>
<ul>
<li>Arquivo <strong>.xlsx</strong> ou <strong>.csv</strong>, com os títulos na primeira linha: <strong>CPF ou CNPJ</strong>, <strong>Nome</strong>, <strong>E-mail</strong> (opcional), <strong>Valor</strong> e <strong>Descrição</strong> (opcionais).</li>
<li>Se quiser um exemplo pronto, clique em <strong>Baixar modelo</strong> na própria tela.</li>
<li>Antes, tenha o serviço cadastrado em <strong>Serviços</strong> (ex.: Mensalidade).</li>
</ul>
<h4>Importar e emitir</h4>
<ol>
<li>Abra a empresa, clique em <strong>Notas</strong> e depois em <strong>Importar planilha</strong> (ou em Importar, no quadro Planilha de clientes).</li>
<li>Em <strong>Planilha (.xlsx ou .csv)</strong>, escolha o arquivo. Em <strong>Competência (mês do serviço)</strong>, confira o mês.</li>
<li>Clique em <strong>Ler planilha</strong>. Se alguma linha tiver problema, a tela diz a linha e o campo: corrija na planilha e clique em <strong>Ler de novo</strong>, ou siga sem essas linhas.</li>
<li>Em <strong>Serviço para todas</strong>, escolha o serviço. Se quiser, escreva a <strong>Descrição da nota</strong> (vazio usa a descrição do serviço; a descrição que vier na planilha vale só para aquela linha).</li>
<li>Confira a lista: cada cliente aparece como <strong>já cadastrado</strong> ou <strong>novo</strong> (o novo é cadastrado sozinho pelo CPF/CNPJ). Linha sem valor usa o valor padrão do serviço. Dá para trocar o serviço de uma linha só. O aviso <strong>já tem nota deste valor no mês</strong> ajuda a não emitir duas vezes.</li>
<li>Deixe marcadas as linhas que quer e clique em <strong>Importar N notas como rascunho</strong>. Nada vai para a Receita ainda.</li>
<li>No quadro dos rascunhos, confira: <strong>Editar</strong> ajusta uma nota, <strong>Apagar</strong> tira o rascunho (o cliente continua cadastrado).</li>
<li>Marque as notas (ou todas, na caixa do cabeçalho) e clique em <strong>Emitir N notas</strong>. Confirme e elas vão para a Receita.</li>
</ol>
<p><strong>Ou agendar para todo mês</strong>: em vez do passo 8, use o quadro <strong>Ou agendar as marcadas para todo mês</strong>: escolha dia, horário, primeiro mês, último mês (opcional) e o e-mail ao cliente, e clique em <strong>Agendar</strong>. Dica: escreva {mes} na descrição (ex.: Mensalidade de {mes}) para cada nota sair com o mês certo. Depois acompanhe em Agendar notas (passo 10).</p>`,
  },
  {
    id: "outro-escritorio",
    titulo: "13. Empresa que já está em outro escritório",
    html: `<p>Uma empresa pode estar cadastrada em mais de um escritório do Teu Emissor (por exemplo, quando ela troca de contador). Só um escritório emite por vez, e o número da nota nunca se repete.</p>
<h4>Se o seu escritório está assumindo a empresa</h4>
<ol>
<li>Cadastre a empresa normalmente, em <strong>+ Cadastrar empresa</strong> (passo 3), de preferência com o certificado da própria empresa (e-CNPJ) ou do responsável legal (e-CPF).</li>
<li>No Cadastro da empresa aparece o aviso de que ela <strong>já está em uso por outro escritório</strong>. Vocês já podem emitir.</li>
<li>Rode <strong>Buscar agora</strong> no Importar (passo 5) para trazer o histórico de notas do ADN. Nada é copiado do outro escritório.</li>
<li>O outro escritório tem <strong>5 dias</strong> para responder. Se não responder, a emissão fica só com vocês quando o certificado é o da própria empresa. Com certificado de procurador, ou se o outro escritório contestar, o suporte do Teu Emissor decide.</li>
</ol>
<h4>Se outro escritório cadastrou uma empresa sua</h4>
<ol>
<li>Aparece um aviso no <strong>Cadastro da empresa</strong>: Outro escritório do TEU EMISSOR cadastrou esta empresa e pediu para assumir a emissão, com a data limite para responder.</li>
<li>Se a empresa saiu mesmo do seu escritório, clique em <strong>Desativar emissão aqui</strong>. A emissão passa para o outro na hora.</li>
<li>Se não está certo, clique em <strong>Contestar</strong>. O suporte do Teu Emissor decide; até lá, nada muda.</li>
</ol>
<p>Quem perde a emissão continua vendo e baixando as notas antigas da empresa, mas não emite nem busca notas novas no ADN.</p>`,
  },
  {
    id: "faturamento-assinado",
    titulo: "14. Faturamento assinado digitalmente",
    html: `<p>O relatório <strong>Faturamento mensal</strong> pode sair em PDF assinado digitalmente (ICP-Brasil) pela empresa e pelo contador, para banco, financiamento ou licitação.</p>
<h4>Uma vez só: cadastrar o contador</h4>
<ol>
<li>No Painel inicial, clique em <strong>Cadastro do contador</strong> (grupo Escritório). Só o administrador do escritório altera.</li>
<li>Preencha o <strong>Nome do contador</strong> e o <strong>CRC</strong>.</li>
<li>Escolha o <strong>Certificado A1 do contador (.pfx)</strong>, de preferência o e-CPF dele, e digite a <strong>Senha do certificado</strong>. Ou use um certificado já guardado como procurador.</li>
<li>Clique em <strong>Salvar contador</strong>. Vale para todas as empresas do escritório. Sem esse cadastro, nenhum faturamento sai assinado.</li>
</ol>
<h4>O escritório gera o PDF assinado</h4>
<ol>
<li>Abra a empresa, clique em <strong>Relatórios</strong> e em <strong>Faturamento mensal</strong>.</li>
<li>Escolha o período por competência (de/até).</li>
<li>Clique em <strong>Baixar PDF assinado</strong>. O PDF sai assinado pelo certificado de emitir da empresa e pelo contador. Se a empresa emite com certificado de procurador ou não tem certificado, só o contador assina.</li>
</ol>
<h4>O cliente pede e o escritório aprova</h4>
<ol>
<li>O cliente (usuário da empresa) abre <strong>Relatórios › Faturamento mensal</strong>, escolhe o período e clica em <strong>Pedir faturamento assinado</strong>.</li>
<li>O escritório abre <strong>Pedidos de assinatura</strong> (grupo Escritório), confere e clica em <strong>Aprovar e assinar</strong>, ou em <strong>Recusar</strong> com o motivo (o cliente vê).</li>
<li>O cliente baixa em <strong>Meus pedidos</strong>, no botão <strong>Baixar PDF assinado</strong>.</li>
</ol>
<p>Para não precisar aprovar cada pedido de uma empresa, abra o <strong>Cadastro da empresa</strong> e ligue <strong>Faturamento assinado › Liberar automaticamente</strong>.</p>`,
  },
  {
    id: "modulos",
    titulo: "15. Módulos: TEU DAS e TEU BUSCA ADN",
    html: `<p>Cada conta recebe os módulos que contratou. Eles usam as mesmas empresas e as mesmas notas. Com mais de um módulo, ao entrar aparece <strong>Escolha o módulo</strong>, e dá para trocar a qualquer hora pelo topo do menu.</p>
<div class="tabela"><table><tbody><tr><th>Módulo</th><th>Para que serve</th></tr><tr><td>TEU EMISSOR NFSE</td><td>Emitir, cancelar e baixar as notas de serviço, e buscar as notas recebidas no ADN (passos 1 a 14)</td></tr><tr><td>TEU BUSCA ADN</td><td>Só buscar no ADN as notas prestadas e tomadas, conferir nos relatórios e baixar os XMLs em lote. Não emite nem cancela</td></tr><tr><td>TEU DAS</td><td>Apuração do Simples Nacional a partir das notas, com memória de cálculo</td></tr></tbody></table></div>
<h4>TEU DAS: apurar o mês</h4>
<ol>
<li>Abra a empresa. Se o DAS não aparece, ligue em <strong>Cadastro da empresa › Módulos desta empresa</strong>.</li>
<li>Clique em <strong>Apuração do mês</strong> no menu do TEU DAS.</li>
<li>Primeiro, clique em <strong>Configurações</strong>, logo abaixo no menu, e dê ao sistema as receitas e a folha dos 12 meses anteriores (para o RBT12 e o fator R). Até a apuração de fevereiro/2027 são os 12 meses antes do mês apurado; a partir da apuração de março/2027 (Resolução CGSN 200/2026) são os 12 meses antes do mês anterior: março/2027 usa fevereiro/2026 a janeiro/2027. A tela de Configurações já mostra os meses certos de cada apuração. O jeito mais rápido: em <strong>Extrato do PGDAS-D</strong>, escolha os PDFs dos extratos e clique em <strong>Importar extrato</strong>. Também dá para digitar a <strong>Receita bruta</strong> e a <strong>Folha do mês</strong> de cada mês anterior e clicar em <strong>Salvar os 12 meses</strong>, ou usar <strong>Preencher meses vazios com as notas</strong>.</li>
<li>Volte para <strong>Apuração do mês</strong>, escolha a <strong>Competência</strong> e clique em <strong>Ver mês</strong>. A tela mostra o <strong>DAS do mês</strong>, a atividade, o anexo e a faixa, a alíquota efetiva e a parte de cada tributo. Confira com o PGDAS-D.</li>
<li>Em <strong>Folha de</strong> (o mês apurado), digite salários, pró-labore e encargos do mês e clique em <strong>Salvar folha do mês</strong>.</li>
<li>Para as notas usarem essa alíquota, clique em <strong>Usar nas notas de</strong> (o mês que aparece no botão). Sem alíquota guardada para o mês, a nota usa a do cadastro da empresa.</li>
</ol>
<h4>TEU BUSCA ADN: primeiros passos</h4>
<ol>
<li>Clique em <strong>Primeiros passos</strong> no menu.</li>
<li>Clique em <strong>+ Cadastrar empresa</strong> e cadastre pelo certificado A1 (passo 3). Empresa sem certificado mostra <strong>falta o certificado</strong> e o botão <strong>Enviar certificado</strong>.</li>
<li>Clique em <strong>Buscar no ADN</strong> na linha da empresa e, na tela que abre, em <strong>Buscar agora</strong> (passo 5). Depois disso, a busca roda sozinha todo dia de manhã.</li>
<li>No fim do mês, confira as notas em <strong>Relatórios</strong> e use <strong>Baixar em lote</strong> para levar os XMLs ao seu sistema (passo 9).</li>
</ol>`,
  },
  {
    id: "suporte",
    titulo: "16. Falar com o suporte",
    html: `<p>Não achou a resposta neste manual? O suporte do Teu Emissor atende pelo <strong>WhatsApp (55) 99922-9619</strong>.</p>
<ol>
<li>Clique em <strong>Suporte no WhatsApp</strong>, no canto de baixo do menu (ou em <strong>Chamar no WhatsApp</strong>, no alto desta página). Na tela de entrada, use o link <strong>Suporte no WhatsApp</strong>, embaixo do botão Entrar.</li>
<li>O WhatsApp abre com a mensagem pronta. Conte o que aconteceu: o nome da empresa (ou o CNPJ), a tela em que você estava e o que apareceu. Se puder, mande um print da tela.</li>
<li>Clique em enviar e aguarde a resposta.</li>
</ol>
<p>Procure o suporte também para liberar um módulo ou a emissão na sua conta, e para a contestação de troca de escritório (passo 13).</p>`,
  },
  {
    id: "usuarios-escritorio",
    titulo: "17. Mais de uma pessoa no escritório",
    html: `<p>O escritório pode ter mais de uma pessoa entrando no Teu Emissor, cada uma com o próprio e-mail e a própria senha. Todas veem as mesmas empresas da conta, e o histórico mostra quem fez cada coisa.</p>
<h4>Pedir mais um acesso</h4>
<ol>
<li>Fale com o suporte do Teu Emissor (passo 16) e informe o <strong>nome</strong>, o <strong>e-mail</strong> da pessoa e o <strong>papel</strong> dela (veja a tabela abaixo).</li>
<li>A pessoa recebe um e-mail com o link <strong>Criar minha senha</strong>. Ela abre, digita a senha duas vezes e clica em <strong>Criar senha e entrar</strong>. O link vale uma vez só; se vencer, ela usa <strong>Esqueci a senha</strong> na tela de entrada.</li>
<li>Pronto: ela já entra no Painel inicial do escritório, com todas as empresas.</li>
</ol>
<div class="tabela"><table><tbody><tr><th>Papel</th><th>O que pode fazer</th></tr><tr><td>Operador do escritório</td><td>Tudo do dia a dia em todas as empresas da conta: cadastrar empresa e certificado, emitir, cancelar, substituir, importar do ADN, agendar, baixar em lote e ver relatórios</td></tr><tr><td>Administrador do escritório</td><td>Tudo do operador, mais criar os usuários dentro das empresas (passo 3, Usuários da empresa) e o Cadastro do contador (passo 14)</td></tr></tbody></table></div>
<h4>Quando alguém sai do escritório</h4>
<p>Peça ao suporte para <strong>desativar</strong> o acesso da pessoa. Ela deixa de entrar na hora, e tudo o que ela fez (notas, cancelamentos, histórico) continua guardado. Se ela voltar, o acesso pode ser reativado. A conta sempre fica com pelo menos um administrador.</p>
<p><strong>Usuário do escritório ou usuário da empresa?</strong> O usuário do escritório vê todas as empresas da conta. O usuário criado em <strong>Cadastro da empresa › Usuários da empresa</strong> é do cliente e vê só aquela empresa.</p>`,
  },
  {
    id: "regime-normal",
    titulo: "19. Empresa do Lucro Presumido ou do Lucro Real",
    html: `<p>O Teu Emissor emite também para empresas que <strong>não são do Simples Nacional</strong> (Regime Normal: Lucro Presumido ou Lucro Real). A nota dessas empresas já sai com o <strong>IBS e a CBS</strong> da Reforma Tributária, que são obrigatórios na NFS-e delas desde outubro de 2026.</p>
<h4>Cadastrar a empresa</h4>
<ol>
<li>Cadastre a empresa como sempre (passo 3). Se a consulta do CNPJ disser que a empresa não é do Simples, o regime já vem como <strong>Regime Normal — Lucro Presumido</strong>, com um aviso para conferir.</li>
<li>Em <strong>Regime</strong>, confira: <strong>Regime Normal — Lucro Presumido</strong> ou <strong>Regime Normal — Lucro Real</strong>.</li>
<li>Ao escolher Lucro Presumido ou Lucro Real, os campos do Simples (<strong>Alíquota do Simples</strong>, <strong>IBS/CBS no Simples</strong> e <strong>Atividade do Simples</strong>) somem da tela, e aparecem os de tributos aproximados. No Simples é o contrário.</li>
<li>Preencha os <strong>tributos aproximados</strong> (federais, estaduais e municipais, em %). Eles saem na nota como o total aproximado de impostos (Lei da Transparência). Em branco nos três, a nota sai sem esse total.</li>
<li>Clique em <strong>Cadastrar</strong> (ou <strong>Salvar</strong>, se a empresa já existia e você só trocou o regime).</li>
</ol>
<h4>Conferir o serviço</h4>
<p>Cada serviço precisa da <strong>classificação do IBS/CBS</strong> (cClassTrib). O sistema sugere a classificação pela tabela oficial da Receita a partir do código do serviço e da NBS. Se o código tiver mais de uma classificação possível, escolha a certa na própria nota, no quadro <strong>IBS e CBS</strong> (passo 27), ou no cadastro do serviço. Sem ela, a nota não é emitida e o sistema avisa o que falta.</p>
<h4>Emitir</h4>
<p>A Nova nota é igual à das outras empresas (passo 6). A diferença está no que vai para a Receita:</p>
<div class="tabela"><table><tbody><tr><th>Na nota</th><th>Lucro Presumido</th><th>Lucro Real</th></tr><tr><td>Simples Nacional</td><td colspan="2">Não optante</td></tr><tr><td>IBS e CBS</td><td colspan="2">Sempre. A Receita calcula os valores: em 2026 é teste (CBS 0,9% e IBS 0,1%) e não se paga nada; a CBS passa a ser cobrada em 2027</td></tr><tr><td>PIS e COFINS da empresa (até a competência 12/2026)</td><td>0,65% e 3%</td><td>1,65% e 7,6%</td></tr><tr><td>A partir de 2027</td><td colspan="2">Sem PIS e COFINS na nota (a CBS entra no lugar)</td></tr><tr><td>ISS</td><td colspan="2">Pela alíquota do município, como hoje. ISS retido e retenções federais funcionam igual</td></tr></tbody></table></div>
<p>O <strong>PIS e a COFINS</strong> da empresa são automáticos: não há campo para preencher. O sistema usa a alíquota do regime (Presumido 0,65% e 3%, cumulativo; Real 1,65% e 7,6%, não cumulativo) sobre o valor do serviço. Quando o tomador retém o PIS e a COFINS (retenções no serviço ou na nota), a nota continua mostrando o PIS e a COFINS da empresa, e o valor retido sai no campo <strong>Contribuições Sociais - Retidas</strong> (a soma de PIS, COFINS e CSLL). Esse total é descontado do valor líquido.</p>
<p>O <strong>IBS e a CBS</strong> também são automáticos: a nota leva a classificação do serviço, e a Receita aplica a alíquota do ano e a redução daquela classificação (por exemplo, 30% para profissões intelectuais, cClassTrib 200052).</p>
<h4>Onde ver o IBS e a CBS</h4>
<ul>
<li>No <strong>PDF da nota</strong> (DANFSe), no quadro <strong>Tributação IBS/CBS</strong>.</li>
<li>No relatório <strong>1. Notas emitidas</strong>, na coluna <strong>IBS/CBS</strong> (soma dos dois) e no destaque do alto.</li>
</ul>
<p>O <strong>TEU DAS</strong> não vale para essas empresas: elas não pagam DAS.</p>
<p><strong>A Receita recusou?</strong> Leia o motivo na tela da nota. Os mais comuns são a classificação do IBS/CBS do serviço e o endereço do tomador (CEP e município precisam bater com o cadastro dele na Receita). Corrija e clique em <strong>Corrigir e reenviar</strong>.</p>`,
  },
  {
    id: "das-receita",
    titulo: "20. TEU DAS: declarar e gerar o DAS pela Receita",
    html: `<p>A partir do período de apuração de <strong>janeiro de 2027</strong>, o TEU DAS fala direto com o PGDAS-D pela API gratuita da Receita: confere o cálculo, transmite a declaração e gera o DAS em PDF, sem abrir o portal. A Receita liga essa API em <strong>1º de fevereiro de 2027</strong>. Até dezembro de 2026, a declaração continua no portal.</p>
<p>Para falar com a Receita, o sistema usa uma <strong>credencial</strong>. Há dois jeitos: a <strong>do escritório</strong>, uma só para todas as empresas que deram procuração, ou a <strong>da própria empresa</strong>, para quem não deu procuração. Se a empresa tem a dela, o sistema usa a dela; se não tem, usa a do escritório.</p>
<h4>Jeito 1: a credencial do escritório, uma vez só</h4>
<ol>
<li>Entre em <strong>consumo.tributos.gov.br</strong> com o gov.br do <strong>CNPJ do escritório</strong>.</li>
<li>Abra <strong>Gerar Credencial de Acesso para API</strong> › <strong>Nova Credencial</strong> › <strong>Gerar Token</strong>. Dê um nome, escolha a validade (até 5 anos) e aceite os termos.</li>
<li>Copie o <strong>Client ID</strong> e o <strong>Client Secret</strong>.</li>
<li>No Teu Emissor, abra uma empresa, clique em <strong>Configurações</strong> (menu do TEU DAS, abaixo de Apuração do mês). No quadro <strong>Credencial do escritório</strong>, preencha o CNPJ do escritório, o Client ID, o Client Secret e a validade, e clique em <strong>Guardar credencial</strong>. O sistema já testa com a Receita e mostra se ela aceitou. Só o administrador do escritório faz isso, e vale para todas as empresas com procuração.</li>
</ol>
<p><strong>Procuração, uma vez por empresa:</strong> cada empresa precisa dar <strong>procuração eletrônica</strong> ao escritório no e-CAC (Portal de Serviços da Receita › Procurações), incluindo os serviços do Simples Nacional. Sem ela, a Receita recusa o pedido e o TEU DAS mostra o motivo.</p>
<h4>Jeito 2: a credencial da própria empresa, sem procuração</h4>
<ol>
<li>A empresa entra em <strong>consumo.tributos.gov.br</strong> com o gov.br do <strong>CNPJ dela</strong>. Se tem filial, é o CNPJ da <strong>matriz</strong>, e a mesma credencial vale para as filiais.</li>
<li>Ela gera a credencial do mesmo jeito: <strong>Gerar Credencial de Acesso para API</strong> › <strong>Nova Credencial</strong> › <strong>Gerar Token</strong>, e copia o <strong>Client ID</strong> e o <strong>Client Secret</strong>.</li>
<li>No Teu Emissor, abra a empresa e clique em <strong>Configurações</strong>. No quadro <strong>Credencial desta empresa</strong>, abra <strong>Cadastrar a credencial da empresa</strong>, cole o Client ID e o Client Secret, informe a validade e clique em <strong>Guardar credencial da empresa</strong>. O sistema testa com a Receita na hora.</li>
</ol>
<p>O <strong>Client Secret</strong> funciona como uma senha: guarde com cuidado e não mande em grupos. No sistema ele fica cifrado e não aparece mais na tela. Se depois a empresa der procuração ao escritório, use <strong>Remover a credencial da empresa</strong> e ela volta a usar a do escritório.</p>
<h4>Todo mês: conferir, transmitir e gerar o DAS</h4>
<ol>
<li>Abra a empresa, clique em <strong>Apuração do mês</strong>, escolha a <strong>Competência</strong> e clique em <strong>Ver mês</strong>.</li>
<li>No alto, o resumo mostra a receita do mês, o RBT12, o fator R, o valor do DAS e se o mês já foi transmitido. Confira o quadro <strong>Atividades do mês</strong>: cada nota entra na atividade do PGDAS-D 2027 do serviço (a mesma Atividade do Simples do cadastro), separada por estabelecimento, por município (quando o ISS é de outro município) e por ISS retido. Para ver o detalhe que vai para a Receita (município e ISS retido), abra <strong>O que vai para a Receita</strong> no quadro <strong>Declarar na Receita</strong>. Se aparecer um aviso vermelho (nota sem atividade, fator R sem folha do mês), corrija antes.</li>
<li>O quadro <strong>Declarar na Receita</strong> tem 3 passos lado a lado; o passo da vez fica destacado e os feitos ficam verdes. No passo 1, clique em <strong>Conferir com a Receita</strong>. Nada é entregue: a Receita só calcula e devolve os valores. Marque <strong>1º mês da empresa no Simples</strong> só se for o primeiro mês dela como optante.</li>
<li>Veja a <strong>Comparação TEU DAS × Receita</strong>, tributo a tributo. Se bateu, aparece <strong>Bateu tributo a tributo</strong>. Se não bateu, confira atividades, RBT12 e folha; se a Receita estiver certa, marque <strong>Conferi a diferença</strong>.</li>
<li>Marque <strong>Confirmo a transmissão</strong> e clique em <strong>Transmitir declaração</strong>. Atenção: a transmissão vai para a Receita e <strong>não tem volta</strong>; depois, só com retificadora. Se as notas mudarem depois da conferência, o sistema pede para conferir de novo.</li>
<li>Baixe o <strong>Recibo</strong> e a <strong>Declaração</strong> em PDF. Se a declaração saiu fora do prazo, vêm também a notificação e o DARF da multa (MAED).</li>
<li>Clique em <strong>Gerar DAS</strong> (para DAS em atraso, informe a data em que vai pagar) e depois em <strong>Baixar DAS</strong>.</li>
</ol>
<p><strong>Retificar</strong>: depois de transmitida, uma nova conferência já sai como <strong>Retificadora</strong>. Corrija as notas, confira de novo e transmita.</p>
<p><strong>Declaração feita no portal</strong>: em <strong>Consultar uma declaração já feita</strong>, digite o número da declaração (17 dígitos) e clique em <strong>Consultar</strong> para guardar o recibo e a declaração em PDF.</p>
<p>A tela <strong>Apuração do mês</strong> tem só o movimento do mês. As receitas e as folhas dos 12 meses anteriores, o início de atividade e a credencial ficam em <strong>Configurações</strong>, no menu. A credencial do escritório é uma só; a da empresa, as receitas e as folhas são de cada empresa. Quando falta algum mês, a apuração mostra o botão <strong>Completar receitas e folhas anteriores</strong>, que leva direto para lá.</p>
<p>Tudo o que foi feito com a Receita no mês fica em <strong>Histórico com a Receita neste mês</strong>, com a hora, o resultado e os PDFs.</p>`,
  },
  {
    id: "obra",
    titulo: "22. Nota de obra: informar o CNO ou o endereço da obra",
    html: `<p>Em serviços de construção, instalação, reforma, demolição e parecidos, a Receita exige saber <strong>qual é a obra</strong>. Sem isso, ela recusa a nota com o erro <strong>E0370</strong> (grupo de informações de obra obrigatório). Exemplo: instalação de placa solar no código 07.02.01.</p>
<h4>Quando aparece</h4>
<p>O quadro <strong>Dados da obra</strong> aparece sozinho na nota quando o código do serviço é um destes: 07.02.01, 07.02.02, 07.04.01, 07.05.01, 07.05.02, 07.06.01, 07.06.02, 07.07.01, 07.08.01, 07.17.01, 07.19.01, 14.14.03 e 14.14.04. Nos outros serviços ele não aparece.</p>
<h4>Preencher</h4>
<ol>
<li>Em <strong>Nova nota</strong>, escolha o tomador e o serviço. Em <strong>Dados da nota</strong>, logo abaixo da NBS, aparece <strong>Dados da obra</strong>.</li>
<li>Se a obra tem CNO (Cadastro Nacional de Obras) ou CEI, clique em <strong>Tenho o CNO ou CEI</strong> e digite os 12 números. Quem costuma ter esse número é o dono da obra ou a construtora.</li>
<li>Se não tem, clique em <strong>Informar o endereço da obra</strong> e digite o <strong>CEP</strong>: a rua e o bairro vêm sozinhos. Complete o <strong>número</strong>. Se a obra é no endereço do cliente, clique em <strong>A obra é no endereço do tomador: copiar</strong>.</li>
<li>A <strong>Inscrição imobiliária</strong> (número do IPTU) é opcional.</li>
<li>Confira o <strong>Município da prestação</strong>: precisa ser a cidade da obra. Ao digitar o CEP, o sistema ajusta sozinho.</li>
<li>Clique em <strong>Emitir</strong>.</li>
</ol>
<h4>A nota já foi rejeitada com E0370</h4>
<ol>
<li>Abra a nota em <strong>Notas</strong> e clique em <strong>Corrigir e reenviar</strong>.</li>
<li>Preencha <strong>Dados da obra</strong> como acima e clique em <strong>Emitir</strong>. Não precisa fazer outra nota.</li>
</ol>
<p><strong>Erro E0380</strong>: o CEP da obra é de uma cidade e o Município da prestação é outro. Deixe os dois iguais e reenvie.</p>
<p>Em <strong>Repetir mês anterior</strong> e em <strong>Emitir outra igual</strong>, a obra da nota antiga já vem preenchida; confira se ainda é a mesma. Em <strong>Agendar notas</strong>, abra <strong>Dados da obra</strong> no agendamento. A planilha de notas não tem os dados da obra: emita essas pela Nova nota.</p>`,
  },
  {
    id: "mensalidade",
    titulo: "23. Mensalidade do Teu Emissor: como pagar",
    html: `<p>A mensalidade pode ser paga pela <strong>própria empresa</strong> ou pelo <strong>escritório</strong>, conforme o combinado com o suporte. Quem está sem cobrança não recebe nada e não precisa fazer nada.</p>
<h4>Pagar</h4>
<ol>
<li>A cobrança chega no e-mail de quem paga, enviada pelo <strong>Asaas</strong>, a empresa que recebe os pagamentos do Teu Emissor.</li>
<li>Faltando 5 dias para vencer, aparece também um aviso no alto da tela do Teu Emissor. Clique em <strong>Pagar agora</strong>.</li>
<li>Na página do Asaas, escolha <strong>Pix</strong>, <strong>boleto</strong> ou <strong>cartão</strong> e pague. Os dados do cartão ficam só no Asaas.</li>
<li>Quando o pagamento cai, o aviso some sozinho. Boleto pode levar até 3 dias úteis.</li>
</ol>
<h4>Se atrasar</h4>
<div class="tabela"><table><tbody><tr><th>Atraso</th><th>O que acontece</th></tr><tr><td>A partir do 1º dia</td><td>Multa de 2% e juros de 1% ao mês, contados por dia. O valor atualizado aparece na página de pagamento</td></tr><tr><td>Até 10 dias</td><td>Tudo funciona. O aviso mostra até que dia dá para emitir</td></tr><tr><td>Mais de 10 dias</td><td>Não emite nota nova. Continua vendo, baixando e cancelando notas</td></tr><tr><td>Pagou</td><td>Volta a emitir sozinho, sem pedir liberação</td></tr></tbody></table></div>
<p>O atraso de uma empresa que paga a própria mensalidade <strong>não afeta as outras empresas</strong> do escritório. Quando é o escritório que paga, a parada vale para todas as empresas dele, menos as que pagam a própria mensalidade.</p>
<h4>Quando o escritório paga: quais empresas contam</h4>
<p>O valor vai pela <strong>faixa</strong> de quantidade de empresas. Contam as empresas ativas que já emitiram alguma nota pelo Teu Emissor. Não contam as que só buscam notas no ADN, as que ainda não emitiram, as desativadas e as que pagam a própria mensalidade. Passar do limite da faixa <strong>não para a emissão</strong>: o suporte combina a mudança antes.</p>
<p><strong>Notas agendadas</strong> que deveriam sair com a emissão parada não saem. Depois de pagar, abra <strong>Agendar notas</strong> e use <strong>Detalhes › Emitir agora</strong>.</p>
<p>Precisa de mais prazo ou quer mudar quem paga? Fale com o suporte (passo 16).</p>`,
  },
  {
    id: "simples-2027",
    titulo: "24. Simples 2027: completar o cadastro para o IBS e a CBS",
    html: `<p>A partir de <strong>01/03/2027</strong>, a nota das empresas do Simples Nacional (ME e EPP) precisa levar o <strong>IBS e a CBS</strong> (Ato Conjunto RFB/CGIBS 27/2026). Para isso, o cadastro precisa de três códigos. A partir de <strong>04/01/2027</strong>, enquanto faltar algum, aparece um aviso no alto do painel. Ele não impede emitir: até março as notas continuam saindo normalmente.</p>
<h4>Ver o que falta</h4>
<ul>
<li><strong>Escritório</strong>: no Painel inicial, clique em <strong>Ver o que falta</strong>, no aviso. Aparecem todas as empresas com pendência; as que emitiram nota nos últimos meses vêm primeiro.</li>
<li><strong>Com uma empresa aberta</strong>: o aviso fica no Painel da empresa, e a lista mostra só ela.</li>
</ul>
<h4>1. Atividade do Simples (na empresa)</h4>
<ol>
<li>Na linha da empresa, escolha a atividade na lista e clique em <strong>Salvar</strong>. Só o escritório preenche este campo.</li>
<li>Se a empresa tem serviços de anexos diferentes, escolha aqui a principal e, no cadastro do serviço diferente, escolha a <strong>Atividade do Simples</strong> dele.</li>
</ol>
<div class="tabela"><table><tbody><tr><th>Código</th><th>Quando usar</th></tr><tr><td>07</td><td>Serviço com ISS, tributado só pelo Anexo III</td></tr><tr><td>08</td><td>Contabilidade que paga ISS fixo ao município</td></tr><tr><td>09</td><td>Serviço sujeito ao Fator R (Anexo III ou V)</td></tr><tr><td>14</td><td>Serviço do Anexo IV</td></tr></tbody></table></div>
<p>Os outros códigos (transporte municipal, locação sem ISS e construção) estão na lista. Na dúvida, confira com o contador da empresa: o sistema não escolhe por você.</p>
<h4>2. Classificação e indicador (no serviço)</h4>
<ol>
<li>Na linha da empresa, clique em <strong>Preencher</strong> ao lado do serviço. O cadastro do serviço abre.</li>
<li>Se falta a <strong>NBS</strong>, escolha-a primeiro: em muitos serviços o sistema acha o resto sozinho pela tabela da Receita, e aparece <strong>Automático</strong>.</li>
<li>Se ainda aparecer <strong>Escolha…</strong>, escolha a <strong>Classificação tributária (cClassTrib)</strong> e o <strong>Indicador da operação (cIndOp)</strong>.</li>
<li>Clique em <strong>Salvar</strong> e volte ao <strong>Painel</strong>, no aviso. O que foi resolvido sai da lista.</li>
</ol>
<p>Quando tudo estiver preenchido, o aviso some sozinho. Serviço que não é mais usado pode ser arquivado, e deixa de contar. O <strong>MEI</strong> e as empresas do Lucro Presumido ou Real não entram nesta lista.</p>
<p><strong>Atenção:</strong> a data de março vale para quem paga o IBS e a CBS dentro do Simples. Quem optou por pagar pelo regime regular pode ter prazo diferente: confira com o contador.</p>`,
  },
  {
    id: "arquivar-servicos",
    titulo: "25. Arquivar serviços que não usa mais",
    html: `<p>A busca no ADN e as notas emitidas cadastram serviços sozinhas, e a lista pode ficar comprida. Arquive os que não usa: eles saem da lista e da escolha na Nova nota, mas <strong>nada é apagado</strong>.</p>
<h4>Arquivar vários de uma vez</h4>
<ol>
<li>Abra a empresa e clique em <strong>Serviços</strong> no menu.</li>
<li>Marque a caixa ao lado de cada serviço. Para marcar todos os que aparecem, use a caixa do cabeçalho da tabela. Dica: procure antes por um nome ou código, e a caixa do cabeçalho marca só os encontrados.</li>
<li>Clique em <strong>Arquivar N serviços</strong>, acima da lista.</li>
<li>Arquivou por engano? Clique em <strong>Desfazer</strong>, no aviso verde que aparece.</li>
</ol>
<h4>Arquivar um só</h4>
<p>Clique em <strong>Arquivar</strong> na linha do serviço.</p>
<h4>Trazer de volta</h4>
<ol>
<li>Em <strong>Serviços</strong>, clique em <strong>Ver arquivados</strong>.</li>
<li>Clique em <strong>Reativar</strong> na linha, ou marque vários e clique em <strong>Reativar N serviços</strong>.</li>
</ol>
<p>As notas já emitidas não mudam. As <strong>notas agendadas</strong> que usam um serviço arquivado <strong>continuam saindo</strong>: para parar, clique em <strong>Pausar</strong> no agendamento (passo 10). Se a busca no ADN encontrar de novo um serviço arquivado, com o mesmo código e a mesma descrição, ele continua arquivado.</p>`,
  },
  {
    id: "apagar-notas",
    titulo: "26. Apagar rascunhos e notas rejeitadas",
    html: `<p>Nota que não chegou a ser emitida pode sair da lista: o <strong>rascunho</strong> e a <strong>rejeitada</strong>. Isso não muda nada na Receita.</p>
<h4>Apagar uma</h4>
<ol>
<li>Abra a empresa e clique em <strong>Notas</strong> no menu.</li>
<li>Na linha da nota, clique em <strong>Apagar</strong> e confirme em <strong>Sim</strong>.</li>
</ol>
<h4>Apagar várias de uma vez</h4>
<ol>
<li>Marque a caixa ao lado de cada nota. A caixa do cabeçalho marca todos os rascunhos e rejeitadas que aparecem na lista.</li>
<li>Clique em <strong>Apagar N notas</strong>, acima da lista, e confirme em <strong>Sim, apagar</strong>.</li>
</ol>
<p><strong>Atenção:</strong> não dá para desfazer. Se a nota ainda precisa sair, use <strong>Corrigir</strong> em vez de apagar.</p>
<h4>O que não pode ser apagado</h4>
<ul>
<li><strong>Nota autorizada</strong>: ela existe na Receita. Abra a nota e use <strong>Cancelar</strong> ou <strong>Substituir</strong>.</li>
<li><strong>Rejeitada por “Receita indisponível”</strong> ou porque a Receita já tem uma nota com o mesmo número: a nota pode ter sido emitida. Na primeira, clique em <strong>Corrigir</strong> e emita de novo, que o sistema confere antes; na segunda, confira no portal da NFS-e.</li>
<li><strong>Rascunho agendado</strong> que ainda vai sair neste mês: clique em <strong>Pausar</strong> no agendamento (passo 10) e depois apague.</li>
</ul>
<p>O boleto que estava anexado à nota apagada não se perde: ele volta para <strong>Vincular boletos</strong>, para conferir.</p>`,
  },
  {
    id: "ibscbs-nota",
    titulo: "27. Indicador da operação (IndOp) direto na nota",
    html: `<p>Nas empresas que mandam IBS e CBS na nota, a Receita pede dois códigos: a <strong>Classificação tributária (cClassTrib)</strong> e o <strong>Indicador da operação (cIndOp)</strong>. Eles aparecem na própria nota, no quadro <strong>IBS e CBS</strong>. Não precisa mais voltar ao cadastro do serviço para preencher.</p>
<h4>Quando aparece</h4>
<p>Em todas as notas das empresas do <strong>Lucro Presumido</strong> e do <strong>Lucro Real</strong>. Nas empresas do <strong>Simples</strong> e no <strong>MEI</strong>, o quadro aparece quando o envio do IBS e da CBS do Simples for ligado no sistema.</p>
<h4>Preencher na Nova nota</h4>
<ol>
<li>Em <strong>Nova nota</strong>, escolha o tomador e o serviço. Em <strong>Dados da nota</strong>, logo abaixo da NBS, aparece <strong>IBS e CBS</strong>.</li>
<li>Se o serviço já tem os códigos no cadastro, ou se a tabela da Receita só tem uma opção para ele, os dois campos já vêm preenchidos. É só conferir.</li>
<li>Se aparecer <strong>Escolha…</strong>, escolha o código na lista. Ela mostra só o que a tabela da Receita aceita para aquele serviço e NBS; quando a NBS não está na tabela, mostra todos.</li>
<li>Deixe marcado <strong>Guardar esta escolha no cadastro do serviço</strong> para o campo já vir preenchido na próxima nota.</li>
<li>Clique em <strong>Emitir</strong>. Se ainda faltar algum código, o sistema avisa na tela e a nota não vai para a Receita.</li>
</ol>
<p>Precisa de um código diferente só desta vez? Troque na nota: o cadastro do serviço não muda.</p>
<h4>Repetir mês anterior e Agendar notas</h4>
<p>O mesmo quadro aparece em <strong>Editar</strong>, no Repetir mês anterior, e na janela de <strong>Agendar notas</strong>, depois de escolher o serviço. Um agendamento sem o código não é salvo, para a nota não parar no dia da emissão.</p>
<h4>A nota já foi rejeitada por falta do código</h4>
<p>Abra a nota em <strong>Notas</strong>, clique em <strong>Corrigir e reenviar</strong>, preencha o quadro <strong>IBS e CBS</strong> e clique em <strong>Emitir</strong>.</p>
<p>Não sabe qual indicador usar? Confira com o contador da empresa: o sistema mostra as opções, mas não escolhe por você quando há mais de uma.</p>`,
  },
  {
    id: "teste-emissao",
    titulo: "28. Testar a emissão grátis e contratar um plano",
    html: `<p>O escritório que usa o Teu Emissor só para <strong>buscar no ADN</strong> pode testar a emissão de notas por <strong>7 dias grátis</strong> e contratar um plano sozinho, sem esperar liberação.</p>
<h4>Começar o teste</h4>
<ol>
<li>Ao entrar, clique em <strong>Começar os 7 dias grátis</strong>, na janela ou no quadro de <strong>Primeiros passos</strong>.</li>
<li>A emissão abre na hora, com as empresas e os certificados que você já cadastrou. Não pede cartão.</li>
<li>Abra a empresa no <strong>Painel inicial</strong>, confira os dados fiscais em <strong>Cadastro da empresa</strong> e emita pela <strong>Nova nota</strong> (passo 6). São notas de verdade, com valor fiscal.</li>
</ol>
<p>Uma faixa no alto da tela mostra quantos dias faltam. O teste vale uma vez por escritório.</p>
<h4>Contratar</h4>
<ol>
<li>Clique em <strong>Contratar</strong>, na faixa do teste, ou em <strong>Emitir notas: planos</strong>, no menu.</li>
<li>Informe <strong>quantas empresas vão emitir nota</strong>. O sistema marca o plano certo e mostra o valor por mês.</li>
<li>Confira os dados de quem paga, marque que concorda e clique em <strong>Contratar</strong>. Só o administrador do escritório contrata.</li>
<li>A emissão fica liberada na hora. A fatura aparece em <strong>Plano e faturas</strong>, no menu do Painel inicial, com o link para pagar por Pix, boleto ou cartão.</li>
</ol>
<p>O 1º vencimento é no fim do teste, com pelo menos 3 dias para pagar. Para mudar de plano ou cancelar, fale com o suporte.</p>
<h4>Se não contratar</h4>
<p>Nada é cobrado. Depois do último dia, o acesso volta a ser só buscar no ADN e baixar em lote. As notas emitidas no teste continuam nos <strong>Relatórios</strong> e no <strong>Baixar em lote</strong>, e as notas agendadas deixam de sair. Para cancelar uma dessas notas sem contratar, use o portal da NFS-e.</p>`,
  },
];

/** Ordem do manual: passos 1 a 9, passos 10 em diante e, no fim, as Dúvidas comuns. */
export const SECOES: Secao[] = [
  BASE.s1!, BASE.s2!, BASE.s3!, BASE.s4!, BASE.s5!, BASE.s6!, BASE.s7!, BASE.s8!, BASE.s9!, BASE.s10!,
  ...NOVAS,
  BASE.s11!,
];

export const SUMARIO: { id: string; titulo: string }[] = SECOES.map(({ id, titulo }) => ({ id, titulo }));

export const MANUAL_HTML = INTRO + SECOES.map((s) => `<h2 id="${s.id}">${s.titulo}</h2>${s.html}`).join("");
