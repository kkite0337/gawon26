# gawon26

Login + realtime shared note for [gawon26.kr](http://gawon26.kr).

## Setup

1. Create a free project at [supabase.com](https://supabase.com).
2. Copy `.env.example` → `.env` and fill in the project URL + anon key.
3. In Supabase SQL Editor, run `supabase/schema.sql`.
4. Authentication → Providers → Email → disable **Confirm email**.

```bash
npm install
npm run dev
```
