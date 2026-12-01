import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { CsvExportTemplate } from './dtos/csvExportTemplateResponse.dto';
import { BillingExportAccessService } from './billing-export-access.service';
import { CsvExportTemplatesService } from './csv-export-templates.service';
import {
  CreateCsvExportTemplateDto,
  CsvExportTemplateListQueryDto,
  UpdateCsvExportTemplateDto,
} from './dtos/csvExportTemplate.dto';

// Same permission as the /csv-export frontend routes. Templates are shared instance-wide; billing transaction
// templates additionally need billing export access (billing.read and the billing license module).
@ApiTags('Analytics')
@Controller('analytics/csv-export-templates')
export class CsvExportTemplatesController {
  public constructor(
    private readonly templatesService: CsvExportTemplatesService,
    private readonly billingAccess: BillingExportAccessService,
  ) {}

  @Get()
  @Auth('resources.reports.export')
  @ApiResponse({
    status: 200,
    description:
      'All CSV export templates (optionally filtered by export type); billing transaction templates only for callers with billing export access',
    type: [CsvExportTemplate],
  })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - requires resources.reports.export (billing transaction templates also billing.read and the billing license module)',
  })
  @ApiOperation({
    summary: 'List CSV export templates',
    operationId: 'getCsvExportTemplates',
  })
  public async findAll(@Query() query: CsvExportTemplateListQueryDto, @Req() request: AuthenticatedRequest) {
    return this.templatesService.findAll(query.exportType, await this.billingAccess.canExportBilling(request.user));
  }

  @Get(':id')
  @Auth('resources.reports.export')
  @ApiResponse({
    status: 200,
    description: 'The CSV export template',
    type: CsvExportTemplate,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - requires resources.reports.export (billing transaction templates also billing.read and the billing license module)',
  })
  @ApiResponse({ status: 404, description: 'CSV export template not found' })
  @ApiOperation({
    summary: 'Get a CSV export template by id',
    operationId: 'getCsvExportTemplate',
  })
  public async findOne(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    return this.templatesService.findOne(id, await this.billingAccess.canExportBilling(request.user));
  }

  @Post()
  @Auth('resources.reports.export')
  @ApiResponse({
    status: 201,
    description: 'The created CSV export template',
    type: CsvExportTemplate,
  })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid input data' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - requires resources.reports.export (billing transaction templates also billing.read and the billing license module)',
  })
  @ApiResponse({ status: 409, description: 'A template with this name already exists for the export type' })
  @ApiOperation({
    summary: 'Create a CSV export template',
    operationId: 'createCsvExportTemplate',
  })
  public async create(@Body() dto: CreateCsvExportTemplateDto, @Req() request: AuthenticatedRequest) {
    return this.templatesService.create(dto, await this.billingAccess.canExportBilling(request.user));
  }

  @Patch(':id')
  @Auth('resources.reports.export')
  @ApiResponse({
    status: 200,
    description: 'The updated CSV export template',
    type: CsvExportTemplate,
  })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid input data' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - requires resources.reports.export (billing transaction templates also billing.read and the billing license module)',
  })
  @ApiResponse({ status: 404, description: 'CSV export template not found' })
  @ApiResponse({ status: 409, description: 'A template with this name already exists for the export type' })
  @ApiOperation({
    summary: 'Update a CSV export template',
    operationId: 'updateCsvExportTemplate',
  })
  public async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCsvExportTemplateDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.templatesService.update(id, dto, await this.billingAccess.canExportBilling(request.user));
  }

  @Delete(':id')
  @Auth('resources.reports.export')
  @HttpCode(204)
  @ApiResponse({
    status: 204,
    description: 'The template was deleted',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - requires resources.reports.export (billing transaction templates also billing.read and the billing license module)',
  })
  @ApiResponse({ status: 404, description: 'CSV export template not found' })
  @ApiOperation({
    summary: 'Delete a CSV export template',
    operationId: 'deleteCsvExportTemplate',
  })
  public async remove(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    await this.templatesService.remove(id, await this.billingAccess.canExportBilling(request.user));
  }
}
