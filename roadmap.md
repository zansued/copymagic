# Roadmap

- [x] Vincular `projects.brand_profile_id` a `brand_profiles` com exclusão segura.
- [x] Adicionar seleção de marca na criação e no detalhe do projeto, incluindo auto-save e selo no cabeçalho.
- [x] Enviar o DNA vinculado às 9 etapas e injetá-lo no prompt somente quando presente.
- [x] Validar regras, geração com/sem marca, build e fluxo na interface.
- [x] Corrigir a exposição de leitura da tabela `profiles` identificada pela verificação de segurança.

Validação: cinco testes passaram; interface verificada com respostas simuladas (marca padrão sem gravação, geração com/sem DNA e seletor na criação). Geração real com o provedor não foi executada.
