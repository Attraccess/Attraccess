import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { CreateStatisticsViewDto, StatisticsViewDto, UpdateStatisticsViewDto } from './dtos/statisticsView.dto';
import { StatisticsViewsService } from './statistics-views.service';

/** A saved view only holds filters. The figures still come from the statistics endpoints with their own checks. */
const canChoosePeople = ({ user }: AuthenticatedRequest) => user.effectivePermissions.has('resources.reports.export');

@ApiTags('Analytics')
@Controller('analytics/statistics-views')
export class StatisticsViewsController {
  constructor(private readonly viewsService: StatisticsViewsService) {}

  @Get()
  @Auth()
  @ApiOperation({ summary: 'Get your saved views of the statistics page', operationId: 'getStatisticsViews' })
  @ApiResponse({ status: 200, type: StatisticsViewDto, isArray: true })
  getViews(@Req() request: AuthenticatedRequest): Promise<StatisticsViewDto[]> {
    return this.viewsService.list(request.user.id);
  }

  @Post()
  @Auth()
  @ApiOperation({ summary: 'Save filters of the statistics page as a view', operationId: 'createStatisticsView' })
  @ApiResponse({ status: 201, type: StatisticsViewDto })
  @ApiResponse({ status: 403, description: 'People were chosen without the permission to see others' })
  @ApiResponse({ status: 409, description: 'The name is taken' })
  @ApiResponse({ status: 422, description: 'Too many views' })
  createView(@Req() request: AuthenticatedRequest, @Body() dto: CreateStatisticsViewDto): Promise<StatisticsViewDto> {
    return this.viewsService.create(request.user.id, dto, canChoosePeople(request));
  }

  @Patch(':id')
  @Auth()
  @ApiOperation({ summary: 'Change one of your saved views', operationId: 'updateStatisticsView' })
  @ApiResponse({ status: 200, type: StatisticsViewDto })
  @ApiResponse({ status: 403, description: 'People were changed without the permission to see others' })
  @ApiResponse({ status: 404, description: 'You have no view with this id' })
  @ApiResponse({ status: 409, description: 'The name is taken' })
  updateView(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateStatisticsViewDto,
  ): Promise<StatisticsViewDto> {
    return this.viewsService.update(request.user.id, id, dto, canChoosePeople(request));
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete one of your saved views', operationId: 'deleteStatisticsView' })
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'You have no view with this id' })
  deleteView(@Req() request: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.viewsService.delete(request.user.id, id);
  }
}
