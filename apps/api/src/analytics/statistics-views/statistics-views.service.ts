import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { UNIT_OF_WORK, type UnitOfWork } from '../../database/unit-of-work';
import { CreateStatisticsViewDto, StatisticsViewFiltersDto, UpdateStatisticsViewDto } from './dtos/statisticsView.dto';
import {
  STATISTICS_VIEW_STORE,
  statisticsViewNameKey,
  type StatisticsView,
  type StatisticsViewFilters,
  type StatisticsViewStore,
} from './statistics-view-store.port';

export const MAX_STATISTICS_VIEWS = 50;

/** The same answer for a view of somebody else as for one that does not exist. */
const notFound = (id: number) => new NotFoundException(`Saved view ${id} does not exist`);

function toFilters(dto: StatisticsViewFiltersDto): StatisticsViewFilters {
  const isCustom = dto.period === 'custom';
  return {
    period: dto.period,
    start: isCustom ? (dto.start ?? null) : null,
    end: isCustom ? (dto.end ?? null) : null,
    userIds: dto.userIds,
    resourceIds: dto.resourceIds,
    groupId: dto.groupId ?? null,
    maxSessionHours: dto.maxSessionHours ?? null,
  };
}

const sameIds = (first: number[], second: number[]) =>
  first.length === second.length && first.every((id) => second.includes(id));

@Injectable()
export class StatisticsViewsService {
  constructor(
    @Inject(STATISTICS_VIEW_STORE) private readonly store: StatisticsViewStore,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  list(userId: number): Promise<StatisticsView[]> {
    return this.store.list(userId);
  }

  async create(userId: number, dto: CreateStatisticsViewDto, canChoosePeople: boolean): Promise<StatisticsView> {
    const filters = toFilters(dto.filters);
    this.assertMayChoosePeople([], filters.userIds, canChoosePeople);
    return this.uow.run(async (scope) => {
      const views = await this.store.listForUpdate(userId, scope);
      if (views.length >= MAX_STATISTICS_VIEWS) {
        throw new UnprocessableEntityException(`You can save at most ${MAX_STATISTICS_VIEWS} views`);
      }
      this.assertNameFree(views, dto.name);
      const isStartView = dto.isStartView ?? false;
      if (isStartView) await this.store.clearStartView(userId, scope);
      return this.store.create(userId, { name: dto.name, isStartView, filters }, scope);
    });
  }

  async update(
    userId: number,
    id: number,
    dto: UpdateStatisticsViewDto,
    canChoosePeople: boolean,
  ): Promise<StatisticsView> {
    return this.uow.run(async (scope) => {
      const views = await this.store.listForUpdate(userId, scope);
      const current = views.find((view) => view.id === id);
      if (!current) throw notFound(id);
      const filters = dto.filters ? toFilters(dto.filters) : current.filters;
      this.assertMayChoosePeople(current.filters.userIds, filters.userIds, canChoosePeople);
      const name = dto.name ?? current.name;
      this.assertNameFree(
        views.filter((view) => view.id !== id),
        name,
      );
      const next = { id, name, filters, isStartView: dto.isStartView ?? current.isStartView };
      if (next.isStartView && !current.isStartView) await this.store.clearStartView(userId, scope);
      // Deleted since it was read. Failing also keeps the former start view.
      if (!(await this.store.update(userId, next, scope))) throw notFound(id);
      return next;
    });
  }

  async delete(userId: number, id: number): Promise<void> {
    const isDeleted = await this.uow.run((scope) => this.store.delete(userId, id, scope));
    if (!isDeleted) throw notFound(id);
  }

  private assertNameFree(views: StatisticsView[], name: string): void {
    if (views.some((view) => statisticsViewNameKey(view.name) === statisticsViewNameKey(name))) {
      throw new ConflictException('You already have a view with this name');
    }
  }

  /** Without the permission to see others, the people of a view can be kept as they are but not chosen. */
  private assertMayChoosePeople(current: number[], next: number[], canChoosePeople: boolean): void {
    if (!canChoosePeople && !sameIds(current, next)) {
      throw new ForbiddenException('Choosing people needs the permission to see the usage of others');
    }
  }
}
