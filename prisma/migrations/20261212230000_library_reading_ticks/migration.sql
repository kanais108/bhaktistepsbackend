CREATE TABLE public.library_reading_ticks (
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 tick_at timestamptz NOT NULL,
 book_key varchar(40) NOT NULL,
 entry_date date NOT NULL,
 PRIMARY KEY(user_id,tick_at)
);
CREATE INDEX library_reading_ticks_day_idx ON public.library_reading_ticks(user_id,book_key,entry_date);
ALTER TABLE public.library_reading_ticks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.library_reading_ticks FROM PUBLIC, anon, authenticated;
