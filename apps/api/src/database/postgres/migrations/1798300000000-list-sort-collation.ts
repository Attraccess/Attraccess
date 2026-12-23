import { MigrationInterface, QueryRunner } from 'typeorm';
import { LIST_SORT_COLLATION } from '../../list-sort-collation';

/**
 * The collation of server-sorted text columns (ATT-1486): case- and accent-insensitive, so the order does not depend
 * on the database's default collation. Columns keep their collation; only ORDER BY names this one. Needs a PostgreSQL
 * server built with ICU and a database encoding ICU supports, such as UTF-8. The name is unqualified: the search_path puts it in DATABASE_SCHEMA.
 */
export class ListSortCollation1798300000000 implements MigrationInterface {
  name = 'ListSortCollation1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE COLLATION "${LIST_SORT_COLLATION}" (provider = icu, locale = 'und-u-ks-level1', deterministic = false)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP COLLATION "${LIST_SORT_COLLATION}"`);
  }
}
