package migrate

import (
	"context"
	"embed"
	"log"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// The migrations are stored under internal/migrate/sql relative to this file.
// Embed the whole directory to avoid wildcard issues on some tooling.
//
//go:embed sql
var migrationsFS embed.FS

// Run executes embedded SQL migration files in lexicographic order.
func Run(ctx context.Context, pool *pgxpool.Pool) error {
	const dir = "sql"
	entries, err := migrationsFS.ReadDir(dir)
	if err != nil {
		return err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		if strings.HasSuffix(e.Name(), ".sql") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for _, name := range names {
		b, err := migrationsFS.ReadFile(dir + "/" + name)
		if err != nil {
			return err
		}
		sql := string(b)
		if strings.TrimSpace(sql) == "" {
			continue
		}
		if _, err := pool.Exec(ctx, sql); err != nil {
			return err
		}
		log.Printf("migration applied: %s", name)
	}
	log.Println("migrations: up to date")
	return nil
}
