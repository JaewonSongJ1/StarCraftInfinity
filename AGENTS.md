# StarCraft Infinity — AI 에이전트 안내

이 저장소에서 일하는 AI 에이전트는 작업을 시작하기 전에 아래 순서로 읽습니다.

**지침과 작업 파일은 항상 메인 폴더의 것을 읽습니다.** 역할별 작업 폴더(`StarCraftInfinity-wt/...`)의 `agents/`는
그 폴더를 만든 시점의 옛 내용일 수 있습니다. 메인 폴더 경로는 `git worktree list`의 첫 줄입니다.

1. [agents/COMMON.md](agents/COMMON.md) — 모든 역할의 공통 규칙, 파일 소유권, 작업 흐름
2. 맡은 역할의 지침 — 사용자가 역할을 정하지 않았으면 총괄
   - 총괄 [agents/lead.md](agents/lead.md)
   - 서버-맵 [agents/server.md](agents/server.md)
   - 서버-AI [agents/server-ai.md](agents/server-ai.md)
   - 클라이언트 [agents/client.md](agents/client.md)
   - 콘텐츠 [agents/content.md](agents/content.md)
   - 디자인 [agents/design.md](agents/design.md)
   - 검수 [agents/reviewer.md](agents/reviewer.md)
3. 작업 파일 — 메인 폴더의 `handoff/T###-이름.md` (양식은 [agents/HANDOFF.md](agents/HANDOFF.md))

사람을 위한 사용 설명은 [agents/README.md](agents/README.md)에 있습니다.
