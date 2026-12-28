# 60-second demo

Author: divyuuu

**The point:** a website without an API becomes a tool that an AI agent can call, and a person stays in control.

## Prepare (once, 5 minutes)

1. Start everything: `pnpm dev:all`, or `docker compose up -d --build --wait`.
2. Set up the demo data and copy the keys: `pnpm seed:demo`, or `docker compose exec api pnpm seed:demo`.
3. Run the printed `claude mcp add …` command and check it with `claude mcp list`.
4. Sign in to the dashboard with the **owner** key. Open a terminal next to it.
5. The tool `search_students` is now there already. In the demo you build a second one, `find_student`.

## The minute

| Time | Do | Say |
|---|---|---|
| 0:00 | **New workflow** → **Use this website** | "This is a school website without an API. An AI agent would have to guess its way through it." |
| 0:08 | Path `/students`, tick **Sign in first** → **Inspect page** | "I point the dashboard at one page. It finds the search field, the button and the results table." |
| 0:18 | **Continue**, and change the tool name to `find_student` | "It drafts the steps. They are plain data, no code." |
| 0:26 | **Send for review** → tick the box → **Approve version 1** | "Nothing runs until an owner approves exactly these steps. An approved version never changes." |
| 0:34 | Start `claude` and ask: *"Use find_student to look up STU-002."* | "The agent sees one new tool, and calls it." |
| 0:46 | Show the answer: Diya Patel, Math 76, English 84 | "Real data from the website, as JSON." |
| 0:52 | **Audit log**, then the **Kill switch** on the workflow page | "Every call is recorded, and one click takes the tool away from every agent." |

## If something goes wrong

- **The agent does not see the new tool:** it reads the list when it connects. Start `claude` after the approval, or reconnect with `/mcp`.
- **No network:** the demo site and the whole stack run on your computer. Only the AI agent needs the internet.
- **More time (3 minutes):** repeat it with `https://quotes.toscrape.com`. It shows an owner approving a public website, a list instead of a table, and an input inside the address (`/tag/{tag}/`).
