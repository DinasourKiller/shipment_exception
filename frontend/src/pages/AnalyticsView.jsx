import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BarChart3,
  TrendingUp,
  Truck,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Download,
  IndianRupee,
  DollarSign,
  CheckCircle,
  Filter,
  Calendar,
  Layers,
  MapPin,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronUp,
  Printer,
  FileText,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Activity,
  Flame,
  PieChart as PieIcon,
  HelpCircle,
} from 'lucide-react';
import api from '../services/api';
import { formatCurrency } from '../utils/formatters';
import { computeReportChartData, buildReportChartsHtml } from '../utils/reportCharts';
import { useToast } from '../context/ToastContext';

export default function AnalyticsView({ onNavigate, initialTab = 'overview' }) {
  const { showToast } = useToast();

  // API State (Loaded Dynamically from PostgreSQL)
  const [carriers, setCarriers] = useState([]);
  const [rootCauses, setRootCauses] = useState([]);
  const [financialStats, setFinancialStats] = useState(null);
  const [slaStats, setSlaStats] = useState(null);
  const [allExceptions, setAllExceptions] = useState([]);
  const [loading, setLoading] = useState(true);

  // Active Tab (controlled from Sidenav Analytics & Reports submenu)
  const [activeTab, setActiveTab] = useState(initialTab || 'overview'); // 'overview' | 'scorecards' | 'pareto' | 'report'

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  // Advanced Filtration Controls
  const [showFiltersDrawer, setShowFiltersDrawer] = useState(false);
  const nowDate = new Date();
  const [timePeriod, setTimePeriod] = useState('all'); // 'all' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  const [selectedYear, setSelectedYear] = useState(nowDate.getUTCFullYear());
  const [selectedMonth, setSelectedMonth] = useState(nowDate.getUTCMonth()); // 0..11
  const [selectedQuarter, setSelectedQuarter] = useState(Math.floor(nowDate.getUTCMonth() / 3) + 1); // 1..4
  const [selectedWeekAnchor, setSelectedWeekAnchor] = useState(() => {
    const d = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()));
    const diffToMon = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - diffToMon);
    return d.toISOString().slice(0, 10);
  });
  const [timeHorizon, setTimeHorizon] = useState('30d');

  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const QUARTER_LABELS = {
    1: 'Q1 (Jan–Mar)',
    2: 'Q2 (Apr–Jun)',
    3: 'Q3 (Jul–Sep)',
    4: 'Q4 (Oct–Dec)',
  };

  const availableYears = useMemo(() => {
    const cy = new Date().getUTCFullYear();
    const yrs = new Set([cy, cy - 1, cy - 2]);
    allExceptions.forEach((e) => {
      if (e.created_at) yrs.add(new Date(e.created_at).getUTCFullYear());
    });
    return Array.from(yrs).sort((a, b) => b - a);
  }, [allExceptions]);

  const activePeriodRange = useMemo(() => {
    if (timePeriod === 'monthly') {
      const start = new Date(Date.UTC(selectedYear, selectedMonth, 1));
      const end = new Date(Date.UTC(selectedYear, selectedMonth + 1, 1));
      return {
        period: 'monthly',
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        label: `${MONTH_NAMES[selectedMonth]} ${selectedYear}`,
      };
    }
    if (timePeriod === 'quarterly') {
      const startMonth = (selectedQuarter - 1) * 3;
      const start = new Date(Date.UTC(selectedYear, startMonth, 1));
      const end = new Date(Date.UTC(selectedYear, startMonth + 3, 1));
      return {
        period: 'quarterly',
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        label: `Q${selectedQuarter} ${selectedYear}`,
      };
    }
    if (timePeriod === 'yearly') {
      const start = new Date(Date.UTC(selectedYear, 0, 1));
      const end = new Date(Date.UTC(selectedYear + 1, 0, 1));
      return {
        period: 'yearly',
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        label: String(selectedYear),
      };
    }
    if (timePeriod === 'weekly') {
      const parsed = selectedWeekAnchor ? new Date(`${selectedWeekAnchor}T00:00:00Z`) : new Date();
      const diffToMon = (parsed.getUTCDay() + 6) % 7;
      const start = new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate() - diffToMon));
      const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
      const endDisplay = new Date(end.getTime() - 1);
      const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      return {
        period: 'weekly',
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        label: `${fmt(start)} – ${fmt(endDisplay)}, ${endDisplay.getUTCFullYear()}`,
      };
    }
    return { period: 'all', start_date: null, end_date: null, label: 'All Time' };
  }, [timePeriod, selectedYear, selectedMonth, selectedQuarter, selectedWeekAnchor]);
  const [selectedCarrier, setSelectedCarrier] = useState('ALL');
  const [selectedSeverity, setSelectedSeverity] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedSlaStatus, setSelectedSlaStatus] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Carrier Scorecard search & filter
  const [carrierSearch, setCarrierSearch] = useState('');
  const [carrierGradeFilter, setCarrierGradeFilter] = useState('ALL');

  // Interactive Chart States
  const [trendGranularity, setTrendGranularity] = useState('daily');
  const [hoveredTrendPoint, setHoveredTrendPoint] = useState(null);
  const [hoveredDonutSlice, setHoveredDonutSlice] = useState(null);

  // Report Table Pagination
  const [reportPage, setReportPage] = useState(1);
  const itemsPerPage = 10;

  // Carrier Table Pagination
  const [carrierPage, setCarrierPage] = useState(1);
  const carrierItemsPerPage = 8;

  // Printable Summary Modal
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Fetch all live database records from backend APIs scoped to exact selected period range
  const fetchAnalytics = async (range = activePeriodRange) => {
    setLoading(true);
    try {
      const apiParams = range?.period && range.period !== 'all'
        ? { period: range.period, start_date: range.start_date, end_date: range.end_date }
        : {};
      const [carrierRes, rootRes, finRes, slaRes, excRes, shipRes] = await Promise.allSettled([
        api.getCarrierPerformance(apiParams),
        api.getRootCauseDistribution(apiParams),
        api.getFinancialExposure(apiParams),
        api.getSlaCompliance(apiParams),
        api.getExceptions({ page: 1, page_size: 500 }),
        api.getShipments({ page: 1, page_size: 500 }),
      ]);

      // 1. Exceptions (Strictly from PostgreSQL, filtered by exact [start_date, end_date) range)
      let excItems = [];
      if (excRes.status === 'fulfilled' && excRes.value?.ok) {
        const payload = excRes.value.data?.data || excRes.value.data;
        excItems = payload?.items || (Array.isArray(payload) ? payload : []) || [];
      }
      if (range?.start_date || range?.end_date) {
        const startMs = range.start_date ? new Date(range.start_date).getTime() : null;
        const endMs = range.end_date ? new Date(range.end_date).getTime() : null;
        excItems = excItems.filter((e) => {
          if (!e.created_at) return false;
          const t = new Date(e.created_at).getTime();
          if (startMs !== null && t < startMs) return false;
          if (endMs !== null && t >= endMs) return false;
          return true;
        });
      }
      setAllExceptions(excItems);

      // 2. Carriers (Primary: carrier-performance API, Secondary: shipments extraction)
      let carrierList = [];
      if (carrierRes.status === 'fulfilled' && carrierRes.value?.ok) {
        carrierList = carrierRes.value.data?.data?.carriers || carrierRes.value.data?.carriers || [];
      }
      if (carrierList.length === 0 && shipRes.status === 'fulfilled' && shipRes.value?.ok) {
        const rawShipments = shipRes.value.data?.data?.items || shipRes.value.data?.data || shipRes.value.data?.items || [];
        const carrierMap = {};
        rawShipments.forEach((s) => {
          if (s.carrier_code) {
            carrierMap[s.carrier_code] = carrierMap[s.carrier_code] || {
              carrier_code: s.carrier_code,
              carrier_name: s.carrier_name || `${s.carrier_code} Logistics`,
              count: 0,
              delivered: 0,
              onTime: 0,
            };
            carrierMap[s.carrier_code].count += 1;
            if (['DELIVERED', 'COMPLETED', 'CLOSED'].includes((s.status || '').toUpperCase())) {
              carrierMap[s.carrier_code].delivered += 1;
              const isOnTime = s.actual_delivery && s.estimated_delivery
                ? new Date(s.actual_delivery) <= new Date(s.estimated_delivery)
                : (s.status || '').toUpperCase() !== 'DELAYED';
              if (isOnTime) carrierMap[s.carrier_code].onTime += 1;
            }
          }
        });
        carrierList = Object.values(carrierMap).map((c) => ({
          carrier_code: c.carrier_code,
          carrier_name: c.carrier_name,
          total_shipments: c.count,
          exceptions_count: 0,
          exception_rate_pct: 0.0,
          on_time_delivery_pct: c.delivered > 0 ? Math.round((c.onTime / c.delivered) * 1000) / 10 : null,
          avg_recovery_hours: 0.0,
          performance_score: 95.0,
          rating_grade: 'A',
        }));
      }
      setCarriers(carrierList);

      // 3. Root Causes (Primary: root-cause-distribution, Secondary: derived from exceptions)
      let rootItems = [];
      if (rootRes.status === 'fulfilled' && rootRes.value?.ok) {
        rootItems = rootRes.value.data?.data?.items || rootRes.value.data?.items || [];
      }
      if (rootItems.length === 0 && excItems.length > 0) {
        const counts = {};
        excItems.forEach((e) => {
          const type = e.exception_type || e.type || 'OTHER';
          counts[type] = (counts[type] || 0) + 1;
        });
        const tot = excItems.length;
        rootItems = Object.entries(counts).map(([type, count]) => ({
          exception_type: type,
          count,
          percentage: Math.round((count / tot) * 1000) / 10,
          total_financial_loss_usd: 0,
        })).sort((a, b) => b.count - a.count);
      }
      setRootCauses(rootItems);

      // 4. Financial stats
      if (finRes.status === 'fulfilled' && finRes.value?.ok) {
        const fData = finRes.value.data?.data || finRes.value.data;
        if (fData) setFinancialStats(fData);
      }

      // 5. SLA stats
      if (slaRes.status === 'fulfilled' && slaRes.value?.ok) {
        const sData = slaRes.value.data?.data || slaRes.value.data;
        if (sData) setSlaStats(sData);
      }
    } catch (err) {
      console.warn('Analytics loading error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(activePeriodRange);
    setReportPage(1);
    setCarrierPage(1);
  }, [activePeriodRange.period, activePeriodRange.start_date, activePeriodRange.end_date]);

  // Filtered Exceptions calculated dynamically based on active filter criteria
  const filteredExceptions = useMemo(() => {
    return allExceptions.filter((item) => {
      // Carrier filter
      if (selectedCarrier !== 'ALL') {
        const itemCarrier = (
          item.shipment?.carrier_code ||
          item.carrier_code ||
          item.carrier_name ||
          item.assigned_carrier ||
          ''
        ).toUpperCase();
        if (!itemCarrier.includes(selectedCarrier.toUpperCase())) return false;
      }

      // Severity filter
      if (selectedSeverity !== 'ALL') {
        const itemSeverity = (item.severity || item.severity_level || '').toUpperCase();
        if (itemSeverity !== selectedSeverity.toUpperCase()) return false;
      }

      // Category / Type filter
      if (selectedCategory !== 'ALL') {
        const itemType = (item.exception_type || item.type || item.title || '').toUpperCase();
        if (!itemType.includes(selectedCategory.toUpperCase())) return false;
      }

      // SLA Status filter
      if (selectedSlaStatus !== 'ALL') {
        const isBreached = item.is_sla_breached || item.sla_breached || item.status === 'BREACHED';
        if (selectedSlaStatus === 'BREACHED' && !isBreached) return false;
        if (selectedSlaStatus === 'WITHIN_SLA' && isBreached) return false;
      }

      // Text search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesRef = (item.shipment?.external_reference || '').toLowerCase().includes(q);
        const matchesOrder = (item.shipment?.order_number || '').toLowerCase().includes(q);
        const matchesId = (item.tracking_number || item.id || '').toLowerCase().includes(q);
        const matchesDesc = (item.description || item.title || '').toLowerCase().includes(q);
        const matchesCarrier = (item.shipment?.carrier_code || item.carrier_name || item.carrier_code || '').toLowerCase().includes(q);
        if (!matchesRef && !matchesOrder && !matchesId && !matchesDesc && !matchesCarrier) return false;
      }

      return true;
    });
  }, [allExceptions, selectedCarrier, selectedSeverity, selectedCategory, selectedSlaStatus, searchQuery]);

  // Filtered Carrier scorecards
  const filteredCarriers = useMemo(() => {
    return carriers.filter((c) => {
      if (carrierGradeFilter !== 'ALL' && c.rating_grade !== carrierGradeFilter) return false;
      if (carrierSearch.trim()) {
        const q = carrierSearch.toLowerCase();
        const matchesName = (c.carrier_name || '').toLowerCase().includes(q);
        const matchesCode = (c.carrier_code || '').toLowerCase().includes(q);
        if (!matchesName && !matchesCode) return false;
      }
      return true;
    });
  }, [carriers, carrierGradeFilter, carrierSearch]);

  // Dynamic Pagination Slices
  const totalReportPages = Math.max(1, Math.ceil(filteredExceptions.length / itemsPerPage));
  const paginatedExceptions = useMemo(() => {
    const start = (reportPage - 1) * itemsPerPage;
    return filteredExceptions.slice(start, start + itemsPerPage);
  }, [filteredExceptions, reportPage, itemsPerPage]);

  const totalCarrierPages = Math.max(1, Math.ceil(filteredCarriers.length / carrierItemsPerPage));
  const paginatedCarriers = useMemo(() => {
    const start = (carrierPage - 1) * carrierItemsPerPage;
    return filteredCarriers.slice(start, start + carrierItemsPerPage);
  }, [filteredCarriers, carrierPage, carrierItemsPerPage]);

  // Active filters count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (timeHorizon !== '30d') count++;
    if (selectedCarrier !== 'ALL') count++;
    if (selectedSeverity !== 'ALL') count++;
    if (selectedCategory !== 'ALL') count++;
    if (selectedSlaStatus !== 'ALL') count++;
    if (searchQuery.trim()) count++;
    return count;
  }, [timeHorizon, selectedCarrier, selectedSeverity, selectedCategory, selectedSlaStatus, searchQuery]);

  const resetAllFilters = () => {
    setTimeHorizon('30d');
    setSelectedCarrier('ALL');
    setSelectedSeverity('ALL');
    setSelectedCategory('ALL');
    setSelectedSlaStatus('ALL');
    setSearchQuery('');
    setReportPage(1);
    showToast('Filters reset to default', 'info');
  };

  // CSV Export handler (uses filtered client CSV when carrier/severity/category/SLA filters are active)
  const handleExportCsv = async () => {
    const hasClientFilters = selectedCarrier !== 'ALL' || selectedSeverity !== 'ALL' || selectedCategory !== 'ALL' || selectedSlaStatus !== 'ALL' || searchQuery.trim() !== '';
    if (hasClientFilters) {
      generateClientCsv();
      return;
    }
    try {
      const res = await api.exportExceptionsCsv(
        activePeriodRange.period !== 'all'
          ? { period: activePeriodRange.period, start_date: activePeriodRange.start_date, end_date: activePeriodRange.end_date }
          : {}
      );
      if (res.ok) {
        const blob = new Blob([res.data], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Operational_Exceptions_Intelligence_${new Date().toISOString().substring(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast('Dynamic Operational Exceptions CSV exported', 'success');
      } else {
        generateClientCsv();
      }
    } catch (e) {
      generateClientCsv();
    }
  };

  const generateClientCsv = () => {
    const headers = ['Exception ID', 'Consignment Ref', 'Carrier', 'Severity', 'Category', 'Description', 'Status', 'SLA Breached', 'Created At'];
    const rows = filteredExceptions.map((ex) => [
      ex.id || 'N/A',
      ex.shipment?.external_reference || ex.tracking_number || 'N/A',
      ex.shipment?.carrier_code || ex.carrier_code || 'N/A',
      ex.severity || 'MEDIUM',
      (ex.exception_type || 'OTHER').replace(/,/g, ' '),
      (ex.description || ex.title || '').replace(/,/g, ' '),
      ex.status || 'OPEN',
      ex.is_sla_breached ? 'YES' : 'NO',
      ex.created_at || '',
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Filtered_Intelligence_Report_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Filtered intelligence report CSV downloaded', 'success');
  };

  const handleExportJson = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({
      report_generated_at: new Date().toISOString(),
      active_filters: { period: activePeriodRange.label, start_date: activePeriodRange.start_date, end_date: activePeriodRange.end_date, selectedCarrier, selectedSeverity, selectedCategory, selectedSlaStatus },
      financial_summary: financialStats,
      sla_metrics: slaStats,
      carrier_benchmarks: carriers,
      filtered_records_count: filteredExceptions.length,
      records: filteredExceptions,
    }, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `Operational_Analytics_${new Date().toISOString().substring(0, 10)}.json`);
    document.body.appendChild(dlAnchor);
    dlAnchor.click();
    dlAnchor.remove();
    showToast('Executive Analytics JSON exported', 'success');
  };

  // =========================================================================
  // DYNAMIC KPI CALCULATIONS (Scoped to active Carrier / Filters when selected)
  // =========================================================================
  const hasScopedFilters = selectedCarrier !== 'ALL' || selectedSeverity !== 'ALL' || selectedCategory !== 'ALL' || selectedSlaStatus !== 'ALL' || searchQuery.trim() !== '';

  const totalExposureFormatted = useMemo(() => {
    const curr = financialStats?.currency || 'INR';
    if (hasScopedFilters) {
      const sum = filteredExceptions.reduce((acc, ex) => {
        const val = Number(ex.financial_impact?.total_financial_exposure_usd || ex.ai_analysis_report?.financial_impact?.total_financial_exposure_usd || ex.estimated_loss || 0);
        return acc + val;
      }, 0);
      return formatCurrency(sum, curr);
    }
    return formatCurrency(financialStats?.total_exposure_usd || 0, curr);
  }, [financialStats, hasScopedFilters, filteredExceptions]);

  const cargoDamageFormatted = useMemo(() => {
    const curr = financialStats?.currency || 'INR';
    if (hasScopedFilters) {
      const sum = filteredExceptions.reduce((acc, ex) => {
        const val = Number(ex.financial_impact?.cargo_at_risk_usd || ex.ai_analysis_report?.financial_impact?.cargo_at_risk_usd || 0);
        return acc + val;
      }, 0);
      return formatCurrency(sum, curr);
    }
    return formatCurrency(financialStats?.cargo_damage_usd || 0, curr);
  }, [financialStats, hasScopedFilters, filteredExceptions]);

  const complianceRate = useMemo(() => {
    if (hasScopedFilters) {
      const tot = filteredExceptions.length;
      if (tot === 0) return '0.0%';
      const breached = filteredExceptions.filter((ex) => ex.is_sla_breached || ex.sla_breached || ex.status === 'BREACHED').length;
      return `${(((tot - breached) / tot) * 100).toFixed(1)}%`;
    }
    if (slaStats && slaStats.total_exceptions > 0 && slaStats.compliance_rate_pct !== undefined) {
      return `${slaStats.compliance_rate_pct}%`;
    }
    return '0.0%';
  }, [slaStats, hasScopedFilters, filteredExceptions]);

  const avgResolutionHours = useMemo(() => {
    if (hasScopedFilters) {
      const resolved = filteredExceptions.filter((ex) => ex.resolved_at && ex.created_at);
      if (resolved.length === 0) return '0.0 hrs';
      const totalHrs = resolved.reduce((acc, ex) => {
        const diff = (new Date(ex.resolved_at).getTime() - new Date(ex.created_at).getTime()) / 3600000;
        return acc + Math.max(0, diff);
      }, 0);
      return `${(totalHrs / resolved.length).toFixed(1)} hrs`;
    }
    if (slaStats?.avg_resolution_hours !== undefined) {
      return `${slaStats.avg_resolution_hours} hrs`;
    }
    return '0.0 hrs';
  }, [slaStats, hasScopedFilters, filteredExceptions]);

  // =========================================================================
  // DYNAMIC CHART DATA GENERATION (100% computed from database records)
  // =========================================================================

  // 1. DYNAMIC TREND TIMELINE (Continuous period buckets matching Weekly/Monthly/Quarterly/Yearly)
  const dynamicTrendPoints = useMemo(() => {
    const bucketMap = {};
    const orderedKeys = [];
    const registerBucket = (key, label, rawDate) => {
      if (!bucketMap[key]) {
        bucketMap[key] = { label, total: 0, breaches: 0, resolved: 0, rawDate };
        orderedKeys.push(key);
      }
    };

    if (timePeriod === 'yearly') {
      for (let m = 0; m < 12; m += 1) {
        const dt = new Date(Date.UTC(selectedYear, m, 1));
        const key = `${selectedYear}-${String(m + 1).padStart(2, '0')}`;
        const label = dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
        registerBucket(key, label, dt.getTime());
      }
    } else if (timePeriod === 'quarterly') {
      const startMonth = (selectedQuarter - 1) * 3;
      for (let offset = 0; offset < 3; offset += 1) {
        const m = startMonth + offset;
        const dt = new Date(Date.UTC(selectedYear, m, 1));
        const key = `${selectedYear}-${String(m + 1).padStart(2, '0')}`;
        const label = dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
        registerBucket(key, label, dt.getTime());
      }
    } else if (timePeriod === 'monthly') {
      const daysInMonth = new Date(Date.UTC(selectedYear, selectedMonth + 1, 0)).getUTCDate();
      for (let day = 1; day <= daysInMonth; day += 1) {
        const dt = new Date(Date.UTC(selectedYear, selectedMonth, day));
        const key = dt.toISOString().slice(0, 10);
        const label = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        registerBucket(key, label, dt.getTime());
      }
    } else if (timePeriod === 'weekly' && activePeriodRange.start_date) {
      const start = new Date(activePeriodRange.start_date);
      for (let i = 0; i < 7; i += 1) {
        const dt = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
        const key = dt.toISOString().slice(0, 10);
        const label = dt.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
        registerBucket(key, label, dt.getTime());
      }
    }

    if (allExceptions.length === 0 && orderedKeys.length === 0) return [];

    allExceptions.forEach((item) => {
      const d = item.created_at ? new Date(item.created_at) : new Date();
      let key;
      let label;
      let rawDate;
      if (timePeriod === 'yearly' || timePeriod === 'quarterly') {
        key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        label = d.toLocaleDateString('en-US', { month: 'short', year: timePeriod === 'quarterly' ? 'numeric' : undefined, timeZone: 'UTC' });
        rawDate = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
      } else {
        key = d.toISOString().slice(0, 10);
        label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        rawDate = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      }
      if (!bucketMap[key]) {
        if (timePeriod !== 'all') return;
        registerBucket(key, label, rawDate);
      }
      bucketMap[key].total += 1;
      const isBreached = Boolean(item.is_sla_breached || item.sla_breached);
      if (isBreached) {
        bucketMap[key].breaches += 1;
      }
      if ((item.status === 'RESOLVED' || item.status === 'CLOSED') && !isBreached) {
        bucketMap[key].resolved += 1;
      }
    });

    const sorted = Object.values(bucketMap).sort((a, b) => a.rawDate - b.rawDate);
    return timePeriod === 'all' ? sorted.slice(-12) : sorted;
  }, [allExceptions, timePeriod, selectedYear, selectedMonth, selectedQuarter, activePeriodRange.start_date]);

  const maxTrendVal = useMemo(() => {
    if (dynamicTrendPoints.length === 0) return 5;
    const max = Math.max(...dynamicTrendPoints.map((p) => p.total), 1);
    return max <= 5 ? 5 : Math.ceil(max / 5) * 5;
  }, [dynamicTrendPoints]);

  // 2. DYNAMIC FINANCIAL DONUT SLICES (Computed from financialStats; guaranteed 100% sum)
  const dynamicFinancialSlices = useMemo(() => {
    if (!financialStats) return [];
    const damage = Number(financialStats.cargo_damage_usd || 0);
    const penalties = Number(financialStats.contractual_penalties_usd || 0);
    const delays = Number(financialStats.delay_costs_usd || 0);
    const reportedTotal = Number(financialStats.total_exposure_usd || 0);
    const other = Math.max(0, reportedTotal - damage - penalties - delays);
    const total = damage + penalties + delays + other;

    if (total <= 0) return [];

    return [
      { label: 'Direct Cargo Damage', value: damage, color: '#EA341F', pct: ((damage / total) * 100).toFixed(1) },
      { label: 'Contractual SLA Fines', value: penalties, color: '#3B82F6', pct: ((penalties / total) * 100).toFixed(1) },
      { label: 'Delay Transit Charges', value: delays, color: '#F59E0B', pct: ((delays / total) * 100).toFixed(1) },
      { label: 'Auto-Escalated Overhead', value: other, color: '#0D9488', pct: ((other / total) * 100).toFixed(1) },
    ];
  }, [financialStats]);

  // 3. DYNAMIC DIURNAL HOURLY DISTRIBUTION (Computed from filteredExceptions in local timezone)
  const dynamicHourlyData = useMemo(() => {
    const slots = ['00', '02', '04', '06', '08', '10', '12', '14', '16', '18', '20', '22'];
    const counts = {};
    slots.forEach((s) => { counts[s] = 0; });

    (filteredExceptions.length > 0 ? filteredExceptions : allExceptions).forEach((e) => {
      if (e.created_at) {
        const d = new Date(e.created_at);
        if (!Number.isNaN(d.getTime())) {
          const h = d.getHours();
          const slotHour = Math.floor(h / 2) * 2;
          const slotKey = slotHour < 10 ? `0${slotHour}` : `${slotHour}`;
          if (counts[slotKey] !== undefined) {
            counts[slotKey] += 1;
          }
        }
      }
    });

    return slots.map((s) => ({ hour: s, count: counts[s] }));
  }, [filteredExceptions, allExceptions]);

  const maxHourlyCount = useMemo(() => {
    return Math.max(...dynamicHourlyData.map((d) => d.count), 1);
  }, [dynamicHourlyData]);

  // Carrier-scoped & currency-aligned Root Cause Pareto
  const displayedRootCauses = useMemo(() => {
    const isFiltered = selectedCarrier !== 'ALL' || selectedSeverity !== 'ALL' || selectedCategory !== 'ALL' || selectedSlaStatus !== 'ALL' || searchQuery.trim() !== '';
    if (!isFiltered && rootCauses.length > 0) {
      const fx = (financialStats?.currency || 'INR') === 'INR' ? 84.5 : 1;
      return rootCauses.map((r) => ({
        ...r,
        total_financial_loss_usd: Number(r.total_financial_loss_usd || 0) * fx,
      }));
    }
    const total = filteredExceptions.length;
    if (total === 0) return [];
    const byType = {};
    filteredExceptions.forEach((ex) => {
      const t = (ex.exception_type || 'OTHER').toUpperCase();
      if (!byType[t]) byType[t] = { exception_type: t, count: 0, total_financial_loss_usd: 0 };
      byType[t].count += 1;
      const loss = Number(ex.financial_impact?.total_financial_exposure_usd || ex.ai_analysis_report?.financial_impact?.total_financial_exposure_usd || ex.estimated_loss || 0);
      byType[t].total_financial_loss_usd += loss;
    });
    return Object.values(byType)
      .sort((a, b) => b.count - a.count)
      .map((r) => ({
        ...r,
        percentage: (r.count / total) * 100,
      }));
  }, [rootCauses, filteredExceptions, selectedCarrier, selectedSeverity, selectedCategory, selectedSlaStatus, searchQuery, financialStats]);

  // Dynamic Mitigation Playbooks mapped directly to top root causes
  const dynamicPlaybooks = useMemo(() => {
    if (!displayedRootCauses || displayedRootCauses.length === 0) return [];

    return displayedRootCauses.slice(0, 4).map((rc, i) => {
      const type = rc.exception_type || 'DEVIATION';
      const isCold = type.includes('TEMPERATURE') || type.includes('COLD');
      const isMech = type.includes('BREAKDOWN') || type.includes('MECHANICAL');
      const code = isCold ? 'PB-COLD-01' : isMech ? 'PB-MECH-01' : `PB-STD-0${i + 1}`;
      const name = `${type.replace(/_/g, ' ')} Mitigation Playbook`;
      const risk = `${Number(rc.percentage || 0).toFixed(1)}% Disruption Frequency`;
      return {
        code,
        name,
        risk,
        color: i === 0 ? '#991B1B' : i === 1 ? '#92400E' : '#1E40AF',
        bg: i === 0 ? '#FEF2F2' : i === 1 ? '#FFFBEB' : '#EFF6FF',
        border: i === 0 ? '#FECACA' : i === 1 ? '#FDE68A' : '#BFDBFE',
        desc: `Standard automated operating remediation procedure for ${type.replace(/_/g, ' ')}. Mitigation initiated dynamically from PostgreSQL telemetry data.`,
      };
    });
  }, [displayedRootCauses]);

  const reportChartsHtml = useMemo(() => {
    const chartData = computeReportChartData({
      filteredExceptions,
      trendPoints: dynamicTrendPoints,
      maxTrendVal,
      rootCauses: displayedRootCauses,
    });
    return buildReportChartsHtml(chartData);
  }, [filteredExceptions, dynamicTrendPoints, maxTrendVal, displayedRootCauses]);

  return (
    <div style={{ padding: '16px 20px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 14 }}>
      {/* 1. COMPACT PAGE HEADER & ACTIONS */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '12px 18px', borderRadius: 10, border: '1px solid #E2E8F0', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0F172A' }}>
              Operational Intelligence &amp; Analytics
            </h2>
            <span style={{ background: '#EFF6FF', color: '#1D4ED8', fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 5, border: '1px solid #BFDBFE' }}>
              {activePeriodRange.label} ({hasScopedFilters ? `${filteredExceptions.length} of ${allExceptions.length}` : allExceptions.length} records)
            </span>
          </div>
          <p style={{ margin: '2px 0 0', fontSize: 11.5, color: '#64748B' }}>
            Multi-carrier scorecards, root-cause Pareto distributions, and parameterized exception reports.
          </p>
        </div>

        {/* Global Export & Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={() => setIsPrintModalOpen(true)}
            style={{
              padding: '6px 11px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
            title="Preview Printable Executive Summary"
          >
            <Printer size={13} />
            <span>Print Summary</span>
          </button>

          <button
            onClick={handleExportJson}
            style={{
              padding: '6px 11px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
            title="Export Raw Intelligence Dataset (JSON)"
          >
            <FileText size={13} />
            <span>JSON</span>
          </button>

          <button
            onClick={handleExportCsv}
            style={{
              padding: '6px 12px',
              borderRadius: 6,
              border: '1px solid #0F172A',
              background: '#0F172A',
              color: '#FFFFFF',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
            title="Download CSV Exceptions Report"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => fetchAnalytics(activePeriodRange)}
            style={{
              padding: '6px 9px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              background: '#F8FAFC',
              color: '#475569',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
            title="Refresh database analytics"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* 2. CARRIER & PERIOD FILTER BAR */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: 'var(--color-white, #FFFFFF)', padding: '8px 14px', borderRadius: 12, border: '1px solid var(--color-border, #E2E8F0)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-midnight, #0F172A)' }}>
            {activeTab === 'overview' && 'Executive Charts & Trends'}
            {activeTab === 'scorecards' && `Carrier Performance Scorecards (${filteredCarriers.length})`}
            {activeTab === 'pareto' && 'Root Cause Pareto & Loss'}
            {activeTab === 'report' && `Filtered Exceptions Intelligence Report (${filteredExceptions.length})`}
          </span>

          <select
            aria-label="Filter analytics by carrier"
            value={selectedCarrier}
            onChange={(e) => {
              setSelectedCarrier(e.target.value);
              setReportPage(1);
            }}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 9999,
              border: '1px solid var(--color-border, #CBD5E1)',
              background: selectedCarrier !== 'ALL' ? '#EFF6FF' : 'var(--color-bg-page, #F8FAFC)',
              color: selectedCarrier !== 'ALL' ? '#1D4ED8' : 'var(--color-midnight, #0F172A)',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <option value="ALL">All Carriers ({carriers.length})</option>
            {carriers.map((c) => {
              const code = c.carrier_code || c.carrier_name;
              return (
                <option key={code} value={code}>
                  {c.carrier_name || code} ({code})
                </option>
              );
            })}
          </select>
        </div>

        {/* Period Filter Selector: All / Weekly / Monthly / Quarterly / Yearly + Exact Period Picker */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div
            role="group"
            aria-label="Analytics time period"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: 3,
              borderRadius: 9999,
              background: 'var(--color-bg-page, #F1F5F9)',
              border: '1px solid var(--color-border, #E2E8F0)',
              flexWrap: 'wrap',
            }}
          >
            {[
              { id: 'all', label: 'All' },
              { id: 'weekly', label: 'Weekly' },
              { id: 'monthly', label: 'Monthly' },
              { id: 'quarterly', label: 'Quarterly' },
              { id: 'yearly', label: 'Yearly' },
            ].map((opt) => {
              const active = timePeriod === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimePeriod(opt.id)}
                  style={{
                    padding: '5px 12px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    borderRadius: 9999,
                    border: 'none',
                    cursor: 'pointer',
                    background: active ? '#2563EB' : 'transparent',
                    color: active ? '#FFFFFF' : 'var(--color-muted-sage, #64748B)',
                    transition: 'background 0.15s ease, color 0.15s ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {timePeriod === 'weekly' && (
            <input
              type="date"
              aria-label="Select week"
              value={selectedWeekAnchor}
              onChange={(e) => setSelectedWeekAnchor(e.target.value)}
              title="Pick any date to view that Mon–Sun week"
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 9999,
                border: '1px solid var(--color-border, #CBD5E1)',
                background: 'var(--color-white, #FFFFFF)',
                color: 'var(--color-midnight, #0F172A)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            />
          )}

          {timePeriod === 'monthly' && (
            <select
              aria-label="Select month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 9999,
                border: '1px solid var(--color-border, #CBD5E1)',
                background: 'var(--color-white, #FFFFFF)',
                color: 'var(--color-midnight, #0F172A)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {MONTH_NAMES.map((mName, idx) => (
                <option key={mName} value={idx}>{mName}</option>
              ))}
            </select>
          )}

          {timePeriod === 'quarterly' && (
            <select
              aria-label="Select quarter"
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(Number(e.target.value))}
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 9999,
                border: '1px solid var(--color-border, #CBD5E1)',
                background: 'var(--color-white, #FFFFFF)',
                color: 'var(--color-midnight, #0F172A)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {[1, 2, 3, 4].map((q) => (
                <option key={q} value={q}>{QUARTER_LABELS[q]}</option>
              ))}
            </select>
          )}

          {(timePeriod === 'monthly' || timePeriod === 'quarterly' || timePeriod === 'yearly') && (
            <select
              aria-label="Select year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 9999,
                border: '1px solid var(--color-border, #CBD5E1)',
                background: 'var(--color-white, #FFFFFF)',
                color: 'var(--color-midnight, #0F172A)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* 3. TAB 1: EXECUTIVE CHARTS & TRENDS (Includes KPIs + Charts) */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Executive KPI Ribbon */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 14 }}>
            <div className="panel" style={{ padding: '14px 18px', position: 'relative', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#64748B' }}>Total Financial Exposure</span>
                {(financialStats?.currency || 'INR') === 'INR' ? <IndianRupee size={15} color="#EA341F" /> : <DollarSign size={15} color="#EA341F" />}
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#EA341F', marginTop: 3 }}>
                {totalExposureFormatted}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: '#DC2626', marginTop: 3, fontWeight: 600 }}>
                <ArrowUpRight size={12} /> Live PostgreSQL aggregated liability
              </div>
            </div>

            <div className="panel" style={{ padding: '14px 18px', position: 'relative', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#64748B' }}>Direct Cargo Spoilage</span>
                <Flame size={15} color="#D97706" />
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#D97706', marginTop: 3 }}>
                {cargoDamageFormatted}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: '#64748B', marginTop: 3 }}>
                <span>Biopharma cold-chain temperature breaches</span>
              </div>
            </div>

            <div className="panel" style={{ padding: '14px 18px', position: 'relative', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#64748B' }}>Operational SLA Compliance</span>
                <ShieldCheck size={15} color="#166534" />
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#166534', marginTop: 3 }}>
                {complianceRate}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: '#166534', marginTop: 3, fontWeight: 600 }}>
                <CheckCircle size={12} /> {slaStats?.resolved_within_sla !== undefined ? `${slaStats.resolved_within_sla} resolved within SLA` : 'Resolved within target window'}
              </div>
            </div>

            <div className="panel" style={{ padding: '14px 18px', position: 'relative', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#64748B' }}>Avg Resolution Turnaround</span>
                <Clock size={15} color="#0F172A" />
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#0F172A', marginTop: 3 }}>
                {avgResolutionHours}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: '#64748B', marginTop: 3 }}>
                <span>From deviation trigger to mitigation</span>
              </div>
            </div>
          </div>

          {/* Top Charts Row: Trend Area Chart & Financial Exposure Donut */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 16 }}>
            {/* Chart 1: Dynamic Disruption Volume & SLA Breach Trend Area Chart */}
            <div className="panel" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span className="panel-title">Disruption Frequency &amp; SLA Breach Trend</span>
                    <span style={{ fontSize: 10, background: '#EAF7EE', color: '#166534', padding: '2px 6px', borderRadius: 4, fontWeight: 700 }}>
                      PostgreSQL Time Series
                    </span>
                  </div>
                  <span style={{ fontSize: 11, color: '#64748B' }}>
                    Comparing Total Exceptions vs. SLA Breaches dynamically from live records
                  </span>
                </div>
              </div>

              {/* Dynamic SVG Area/Line Chart */}
              <div style={{ position: 'relative', width: '100%', height: 210, marginTop: 4 }}>
                {dynamicTrendPoints.length === 0 ? (
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: 12 }}>
                    No recorded disruption events in database for time series plotting.
                  </div>
                ) : (
                  <svg viewBox="0 0 540 190" style={{ width: '100%', height: '100%', overflow: 'visible' }}>
                    <defs>
                      <linearGradient id="areaGradientBlue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0F172A" stopOpacity="0.30" />
                        <stop offset="100%" stopColor="#0F172A" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal Grid Lines */}
                    {[0, 1, 2, 3].map((idx) => {
                      const y = 20 + idx * 40;
                      const val = Math.round(maxTrendVal * (1 - idx / 3));
                      return (
                        <g key={idx}>
                          <line x1="30" y1={y} x2="520" y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                          <text x="24" y={y + 3} fontSize="9" fill="#94A3B8" textAnchor="end">
                            {val}
                          </text>
                        </g>
                      );
                    })}

                    {/* Plot dynamic points (supports 1+ buckets & prevents X-axis label overlap) */}
                    {(() => {
                      const count = dynamicTrendPoints.length;
                      if (count === 0) return null;
                      const stepX = count > 1 ? (500 - 40) / (count - 1) : 0;
                      const labelStep = count > 12 ? Math.ceil(count / 7) : 1;

                      const pointsTotal = dynamicTrendPoints.map((pt, i) => {
                        const x = count === 1 ? 270 : 40 + i * stepX;
                        const y = 140 - (pt.total / maxTrendVal) * 120;
                        return { x, y, pt, i };
                      });

                      const pointsBreach = dynamicTrendPoints.map((pt, i) => {
                        const x = count === 1 ? 270 : 40 + i * stepX;
                        const y = 140 - (pt.breaches / maxTrendVal) * 120;
                        return { x, y, pt };
                      });

                      const pathTotalArea = count > 1
                        ? `M ${pointsTotal[0].x},${pointsTotal[0].y} ` +
                        pointsTotal.slice(1).map((p) => `L ${p.x},${p.y}`).join(' ') +
                        ` L ${pointsTotal[count - 1].x},140 L ${pointsTotal[0].x},140 Z`
                        : '';

                      const pathTotalLine = count > 1
                        ? `M ${pointsTotal[0].x},${pointsTotal[0].y} ` +
                        pointsTotal.slice(1).map((p) => `L ${p.x},${p.y}`).join(' ')
                        : '';

                      const pathBreachLine = count > 1
                        ? `M ${pointsBreach[0].x},${pointsBreach[0].y} ` +
                        pointsBreach.slice(1).map((p) => `L ${p.x},${p.y}`).join(' ')
                        : '';

                      return (
                        <>
                          {pathTotalArea && <path d={pathTotalArea} fill="url(#areaGradientBlue)" />}
                          {pathTotalLine && <path d={pathTotalLine} fill="none" stroke="#3B82F6" strokeWidth="2.5" strokeLinecap="round" />}
                          {pathBreachLine && <path d={pathBreachLine} fill="none" stroke="#EA341F" strokeWidth="2" strokeDasharray="4 4" strokeLinecap="round" />}

                          {pointsTotal.map((p, i) => {
                            const showLabel = i === 0 || i === count - 1 || i % labelStep === 0;
                            const showDot = count <= 16 || p.pt.total > 0 || p.pt.breaches > 0 || hoveredTrendPoint?.label === p.pt.label;
                            return (
                              <g
                                key={i}
                                onMouseEnter={() => setHoveredTrendPoint({ ...p.pt, cx: p.x, cyTotal: p.y })}
                                onMouseLeave={() => setHoveredTrendPoint(null)}
                                style={{ cursor: 'pointer' }}
                              >
                                <rect x={p.x - Math.max(8, stepX / 2)} y="15" width={Math.max(16, stepX)} height="135" fill="transparent" />
                                {showDot && (
                                  <>
                                    <circle cx={p.x} cy={p.y} r="3.5" fill="#3B82F6" stroke="var(--color-white, #FFFFFF)" strokeWidth="1.5" />
                                    <circle cx={pointsBreach[i].x} cy={pointsBreach[i].y} r="3" fill="#EA341F" stroke="var(--color-white, #FFFFFF)" strokeWidth="1.5" />
                                  </>
                                )}
                                {showLabel && (
                                  <text x={p.x} y="158" fontSize="8.5" fill="#64748B" textAnchor="middle">
                                    {p.pt.label}
                                  </text>
                                )}
                              </g>
                            );
                          })}
                        </>
                      );
                    })()}
                  </svg>
                )}

                {hoveredTrendPoint && (
                  <div
                    style={{
                      position: 'absolute',
                      left: Math.min(400, Math.max(10, hoveredTrendPoint.cx - 50)),
                      top: Math.max(10, hoveredTrendPoint.cyTotal - 55),
                      background: '#0F172A',
                      color: '#FFFFFF',
                      padding: '5px 9px',
                      borderRadius: 6,
                      fontSize: 10.5,
                      boxShadow: '0 4px 14px rgba(0,0,0,0.25)',
                      pointerEvents: 'none',
                      zIndex: 10,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <div style={{ fontWeight: 700, borderBottom: '1px solid #334155', paddingBottom: 2, marginBottom: 3 }}>
                      {hoveredTrendPoint.label}
                    </div>
                    <div>Total Disrupted: <strong style={{ color: '#93C5FD' }}>{hoveredTrendPoint.total}</strong></div>
                    <div>SLA Breached: <strong style={{ color: '#FCA5A5' }}>{hoveredTrendPoint.breaches}</strong></div>
                    <div>Resolved in SLA: <strong style={{ color: '#86EFAC' }}>{hoveredTrendPoint.resolved}</strong></div>
                  </div>
                )}
              </div>

              {/* Legend */}
              <div style={{ display: 'flex', justifyContent: 'center', gap: 20, marginTop: 8, fontSize: 11, color: '#94A3B8' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 12, height: 3, background: '#3B82F6', borderRadius: 2 }} />
                  Total Disrupted Loads
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 12, height: 2, background: '#EA341F', borderTop: '2px dashed #EA341F' }} />
                  SLA Breaches
                </span>
              </div>
            </div>

            {/* Chart 2: Dynamic Financial Exposure Donut Chart */}
            <div className="panel" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ marginBottom: 8 }}>
                <span className="panel-title">Monetary Spillover Exposure</span>
                <div style={{ fontSize: 11, color: '#64748B' }}>
                  Aggregated liability from impact assessments table
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flex: 1, gap: 14 }}>
                {/* SVG Donut (renders all 4 slices dynamically) */}
                <div style={{ position: 'relative', width: 148, height: 148, flexShrink: 0 }}>
                  <svg viewBox="0 0 100 100" style={{ transform: 'rotate(-90deg)', width: '100%', height: '100%' }}>
                    <circle cx="50" cy="50" r="38" stroke="var(--color-border-subtle, #E2E8F0)" strokeWidth="14" fill="none" />
                    {(() => {
                      const circumference = 2 * Math.PI * 38;
                      let cumulativePct = 0;
                      return dynamicFinancialSlices.map((slice, idx) => {
                        const pctVal = parseFloat(slice.pct || 0);
                        if (pctVal <= 0) return null;
                        const segLen = (pctVal / 100) * circumference;
                        const offset = -(cumulativePct / 100) * circumference;
                        cumulativePct += pctVal;
                        return (
                          <circle
                            key={idx}
                            cx="50"
                            cy="50"
                            r="38"
                            stroke={slice.color}
                            strokeWidth={hoveredDonutSlice?.label === slice.label ? '16' : '14'}
                            strokeDasharray={`${segLen} ${circumference}`}
                            strokeDashoffset={offset}
                            fill="none"
                            style={{ cursor: 'pointer', transition: 'stroke-width 0.15s ease' }}
                            onMouseEnter={() => setHoveredDonutSlice(slice)}
                            onMouseLeave={() => setHoveredDonutSlice(null)}
                          />
                        );
                      });
                    })()}
                  </svg>
                  <div
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                      textAlign: 'center',
                      pointerEvents: 'none',
                    }}
                  >
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--color-midnight, #0F172A)' }}>
                      {formatCurrency(Number(financialStats?.total_exposure_usd || 0), financialStats?.currency || 'INR')}
                    </div>
                    <div style={{ fontSize: 9.5, color: '#94A3B8' }}>Total Loss</div>
                  </div>
                </div>

                {/* Slices list */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                  {dynamicFinancialSlices.length === 0 ? (
                    <span style={{ fontSize: 11, color: '#94A3B8' }}>Awaiting monetary exposure calculations...</span>
                  ) : (
                    dynamicFinancialSlices.map((s, idx) => (
                      <div
                        key={idx}
                        onMouseEnter={() => setHoveredDonutSlice(s)}
                        onMouseLeave={() => setHoveredDonutSlice(null)}
                        style={{
                          padding: '6px 9px',
                          borderRadius: 6,
                          background: hoveredDonutSlice?.label === s.label ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                          borderLeft: `3px solid ${s.color}`,
                          fontSize: 11,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--color-midnight, #0F172A)', fontWeight: 700, gap: 8 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                            {s.label}
                          </span>
                          <span>{s.pct}%</span>
                        </div>
                        <div style={{ color: '#94A3B8', fontSize: 10.5, marginTop: 1, paddingLeft: 14 }}>
                          {formatCurrency(Number(s.value || 0), financialStats?.currency || 'INR')}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Charts Row: Carrier Reliability & Diurnal Hourly Curve */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 16 }}>
            {/* Chart 3: Dynamic Carrier Benchmark Comparison */}
            <div className="panel" style={{ padding: '14px 18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <span className="panel-title">Carrier On-Time vs Exception Rate Matrix</span>
                  <div style={{ fontSize: 11, color: '#64748B' }}>All {carriers.length} registered freight carriers from database</div>
                </div>
                <button
                  onClick={() => setActiveTab('scorecards')}
                  style={{ background: 'none', border: 'none', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  Full Scorecards ({carriers.length})
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {carriers.length === 0 ? (
                  <div style={{ padding: '20px 0', textAlign: 'center', color: '#94A3B8', fontSize: 11.5 }}>
                    Zero carriers registered in database.
                  </div>
                ) : (
                  carriers.slice(0, 5).map((c, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#0F172A' }}>
                        <span>{c.carrier_name} ({c.carrier_code})</span>
                        <span style={{ fontSize: 10.5, color: typeof c.on_time_delivery_pct === 'number' ? (c.rating_grade === 'A' ? '#166534' : '#DC2626') : '#64748B' }}>
                          {typeof c.on_time_delivery_pct === 'number' ? `${c.on_time_delivery_pct.toFixed(1)}% On-Time` : 'No Deliveries'} • Grade {c.rating_grade}
                        </span>
                      </div>

                      <div style={{ display: 'flex', height: 8, background: '#F1F5F9', borderRadius: 4, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${typeof c.on_time_delivery_pct === 'number' ? c.on_time_delivery_pct : 0}%`,
                            background: '#166534',
                            height: '100%',
                          }}
                        />
                        <div
                          style={{
                            width: `${c.exception_rate_pct}%`,
                            background: '#EA341F',
                            height: '100%',
                          }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Chart 5: Dynamic 24-Hour Diurnal Anomaly Distribution */}
            <div className="panel" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 10 }}>
                <div>
                  <span className="panel-title">Diurnal Disruption Heat Curve (24h Peak Risk)</span>
                  <div style={{ fontSize: 11, color: '#64748B' }}>
                    Local-time distribution across {(filteredExceptions.length > 0 ? filteredExceptions : allExceptions).length} exceptions
                  </div>
                </div>
                {(() => {
                  const peakSlot = dynamicHourlyData.reduce((best, cur) => (cur.count > best.count ? cur : best), { hour: '00', count: 0 });
                  if (peakSlot.count <= 0) return null;
                  const endH = String((Number(peakSlot.hour) + 2) % 24).padStart(2, '0');
                  return (
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#DC2626', background: '#FEF2F2', border: '1px solid #FECACA', padding: '2px 8px', borderRadius: 9999, whiteSpace: 'nowrap' }}>
                      Peak: {peakSlot.hour}:00–{endH}:00
                    </span>
                  );
                })()}
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'flex-end', height: 116, gap: 8, borderBottom: '1px solid var(--color-border-subtle, #CBD5E1)', paddingTop: 14 }}>
                  {dynamicHourlyData.map((h, idx) => {
                    const hasCount = h.count > 0;
                    const peakThreshold = Math.max(1, Math.ceil(maxHourlyCount * 0.75));
                    const isPeak = hasCount && h.count >= peakThreshold;
                    const barHeightPx = hasCount ? Math.max(12, Math.round((h.count / maxHourlyCount) * 86)) : 4;
                    const slotEnd = String((Number(h.hour) + 2) % 24).padStart(2, '0');
                    return (
                      <div
                        key={idx}
                        title={`${h.hour}:00–${slotEnd}:00 Local: ${h.count} exception${h.count === 1 ? '' : 's'}`}
                        style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}
                      >
                        <span style={{ fontSize: 9.5, fontWeight: hasCount ? 700 : 500, color: isPeak ? '#EA341F' : hasCount ? 'var(--color-midnight, #0F172A)' : '#94A3B8', lineHeight: 1 }}>
                          {h.count}
                        </span>
                        <div
                          style={{
                            width: '100%',
                            maxWidth: 26,
                            height: `${barHeightPx}px`,
                            background: isPeak
                              ? 'linear-gradient(to top, #DC2626, #F87171)'
                              : hasCount
                                ? 'linear-gradient(to top, #2563EB, #60A5FA)'
                                : 'var(--color-border-subtle, rgba(148, 163, 184, 0.3))',
                            borderRadius: '4px 4px 0 0',
                            transition: 'height 0.3s ease',
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: 8, paddingTop: 5 }}>
                  {dynamicHourlyData.map((h, idx) => {
                    const hasCount = h.count > 0;
                    const peakThreshold = Math.max(1, Math.ceil(maxHourlyCount * 0.75));
                    const isPeak = hasCount && h.count >= peakThreshold;
                    return (
                      <div key={idx} style={{ flex: 1, textAlign: 'center', fontSize: 9.5, color: isPeak ? '#EA341F' : '#64748B', fontWeight: isPeak ? 700 : 500 }}>
                        {h.hour}h
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 10.5 }}>
                <span style={{ color: '#64748B' }}>2-hour buckets in your local timezone</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#2563EB', fontWeight: 600 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: '#2563EB' }} /> Normal
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#DC2626', fontWeight: 700 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: '#DC2626' }} /> Peak Zone
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. TAB 2: CARRIER SCORECARDS DIRECTORY (Clean Table Top-Billing) */}
      {activeTab === 'scorecards' && (
        <div className="panel" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {/* Table Header & Controls Bar */}
          <div style={{ padding: '12px 18px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="panel-title">Carrier Performance Scorecards &amp; Benchmark</span>
                <span style={{ fontSize: 11, fontWeight: 700, background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: 6 }}>
                  {filteredCarriers.length} Carriers in Database
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                Composite ranking derived from on-time arrival rate, exception frequency, and recovery turnaround.
              </div>
            </div>

            {/* Carrier Search & Grade Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ position: 'relative', width: 220 }}>
                <Search size={13} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                <input
                  type="text"
                  placeholder="Search carrier code or name..."
                  value={carrierSearch}
                  onChange={(e) => { setCarrierSearch(e.target.value); setCarrierPage(1); }}
                  style={{
                    width: '100%',
                    padding: '5px 8px 5px 28px',
                    borderRadius: 6,
                    border: '1px solid #CBD5E1',
                    fontSize: 11.5,
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <select
                value={carrierGradeFilter}
                onChange={(e) => { setCarrierGradeFilter(e.target.value); setCarrierPage(1); }}
                style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 11.5, background: '#FFFFFF', fontWeight: 600 }}
              >
                <option value="ALL">All Grades</option>
                <option value="A">Grade A (Elite)</option>
                <option value="B">Grade B (Good)</option>
                <option value="C">Grade C (Warning)</option>
                <option value="D">Grade D (Critical)</option>
              </select>
            </div>
          </div>

          {/* Table Container - DIRECTLY VISIBLE & RESPONSIVELY SCROLLABLE */}
          <div
            className="table-responsive table-scroll-container"
            style={{ width: '100%', overflowX: 'auto' }}
          >
            <table style={{ width: '100%', minWidth: 1160, borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#64748B', textAlign: 'left', fontSize: 11, whiteSpace: 'nowrap' }}>
                  <th style={{ padding: '12px 14px' }}>Carrier Partner</th>
                  <th style={{ padding: '12px 12px' }}>Code</th>
                  <th style={{ padding: '12px 12px' }}>On-Time</th>
                  <th style={{ padding: '12px 12px' }}>Shipments</th>
                  <th style={{ padding: '12px 12px' }}>Exceptions</th>
                  <th style={{ padding: '12px 12px' }}>Turnaround</th>
                  <th style={{ padding: '12px 12px' }}>SLA &amp; Resolution</th>
                  <th style={{ padding: '12px 14px' }}>Areas to Improve</th>
                  <th style={{ padding: '12px 12px' }}>Score</th>
                  <th style={{ padding: '12px 12px' }}>Rating Tier</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCarriers.length === 0 ? (
                  <tr>
                    <td colSpan={11} style={{ padding: '36px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                      No carrier records found in database.
                    </td>
                  </tr>
                ) : (
                  paginatedCarriers.map((c, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '12px 14px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Truck size={15} color="#0F172A" style={{ flexShrink: 0 }} />
                          <span>{c.carrier_name || c.carrier_code}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 12px', fontWeight: 600, color: '#0F172A', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                        {c.carrier_code}
                      </td>
                      <td style={{ padding: '12px 12px', fontWeight: 700, whiteSpace: 'nowrap', color: typeof c.on_time_delivery_pct === 'number' ? (c.on_time_delivery_pct >= 90 ? '#166534' : '#DC2626') : '#64748B' }}>
                        {typeof c.on_time_delivery_pct === 'number' ? `${c.on_time_delivery_pct.toFixed(1)}%` : 'N/A'}
                      </td>
                      <td style={{ padding: '12px 12px', color: '#334155', fontWeight: 600, whiteSpace: 'nowrap' }}>{c.total_shipments || 0}</td>
                      <td style={{ padding: '12px 12px', color: c.exceptions_count > 0 ? '#EA341F' : '#64748B', fontWeight: c.exceptions_count > 0 ? 700 : 500, whiteSpace: 'nowrap' }}>
                        {c.exceptions_count || 0}
                      </td>
                      <td style={{ padding: '12px 12px', color: '#475569', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600 }}>{c.avg_recovery_hours ? `${c.avg_recovery_hours.toFixed(1)} hrs` : '-'}</div>
                        {typeof c.avg_variance_hours === 'number' && (
                          <div style={{ fontSize: 10.5, color: c.avg_variance_hours > 0 ? '#DC2626' : '#16A34A', fontWeight: 700 }}>
                            {c.avg_variance_hours > 0 ? `+${c.avg_variance_hours.toFixed(1)}h` : `${c.avg_variance_hours.toFixed(1)}h`} vs est
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px 12px', fontSize: 11, whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 700, color: typeof c.sla_compliance_pct === 'number' && c.sla_compliance_pct < 90 ? '#DC2626' : '#166534' }}>
                          {typeof c.sla_compliance_pct === 'number' ? `${c.sla_compliance_pct.toFixed(1)}% SLA` : 'N/A'}
                        </div>
                        <div style={{ color: '#64748B', fontSize: 10.5 }}>
                          Early: {c.resolved_early_count || 0} &bull; Exceeded: {c.exceeded_estimate_count || 0} &bull; Breach: {c.sla_breach_count || 0}
                        </div>
                      </td>
                      <td style={{ padding: '12px 14px', fontSize: 11, color: '#475569', minWidth: 190, maxWidth: 260, lineHeight: 1.45 }}>
                        {Array.isArray(c.improvement_areas) && c.improvement_areas.length > 0
                          ? c.improvement_areas[0]
                          : 'Maintain current performance'}
                      </td>
                      <td style={{ padding: '12px 12px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap' }}>
                        {c.performance_score?.toFixed(1) || '0.0'}
                      </td>
                      <td style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: 6,
                            fontSize: 10.5,
                            fontWeight: 800,
                            whiteSpace: 'nowrap',
                            background: c.rating_grade === 'A' ? '#DCFCE7' : c.rating_grade === 'B' ? '#FEF3C7' : '#FEE2E2',
                            color: c.rating_grade === 'A' ? '#166534' : c.rating_grade === 'B' ? '#B45309' : '#991B1B',
                          }}
                        >
                          Grade {c.rating_grade || '-'}
                        </span>
                      </td>
                      <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          onClick={() => onNavigate && onNavigate('carriers')}
                          title="Open Carrier Management to edit SLA rules, fleet & settings"
                          style={{
                            padding: '5px 11px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#0F172A',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Carrier Pagination */}
          {filteredCarriers.length > carrierItemsPerPage && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 18px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF' }}>
              <div style={{ fontSize: 11.5, color: '#64748B' }}>
                Showing {(carrierPage - 1) * carrierItemsPerPage + 1} to {Math.min(carrierPage * carrierItemsPerPage, filteredCarriers.length)} of {filteredCarriers.length} carriers
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  disabled={carrierPage === 1}
                  onClick={() => setCarrierPage((p) => Math.max(1, p - 1))}
                  style={{ padding: '4px 10px', borderRadius: 5, border: '1px solid #CBD5E1', background: carrierPage === 1 ? '#F1F5F9' : '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: carrierPage === 1 ? 'not-allowed' : 'pointer' }}
                >
                  Previous
                </button>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0F172A', padding: '0 4px' }}>
                  {carrierPage} / {totalCarrierPages}
                </span>
                <button
                  disabled={carrierPage >= totalCarrierPages}
                  onClick={() => setCarrierPage((p) => Math.min(totalCarrierPages, p + 1))}
                  style={{ padding: '4px 10px', borderRadius: 5, border: '1px solid #CBD5E1', background: carrierPage >= totalCarrierPages ? '#F1F5F9' : '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: carrierPage >= totalCarrierPages ? 'not-allowed' : 'pointer' }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. TAB 3: ROOT CAUSE PARETO & MITIGATION */}
      {activeTab === 'pareto' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 16 }}>
          <div className="panel" style={{ padding: '16px 20px' }}>
            <div style={{ marginBottom: 14 }}>
              <span className="panel-title">Root Cause Pareto Distribution (80/20 Rule)</span>
              <div style={{ fontSize: 11, color: '#64748B' }}>
                PostgreSQL categorization across {displayedRootCauses.reduce((acc, r) => acc + r.count, 0) || filteredExceptions.length} logged deviations
                {selectedCarrier !== 'ALL' ? ` • Carrier: ${selectedCarrier}` : ''}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {displayedRootCauses.length === 0 ? (
                <div style={{ padding: '20px 0', textAlign: 'center', color: '#94A3B8', fontSize: 11.5 }}>
                  No root cause data available for this filter.
                </div>
              ) : (
                displayedRootCauses.map((rc, idx) => (
                  <div key={idx}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 3 }}>
                      <span>{rc.exception_type.replace(/_/g, ' ')}</span>
                      <span style={{ color: '#0F172A' }}>
                        {rc.count} disruptions ({rc.percentage.toFixed(1)}%)
                      </span>
                    </div>
                    <div style={{ height: 7, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.min(100, rc.percentage)}%`,
                          height: '100%',
                          background: idx === 0 ? '#EA341F' : idx === 1 ? '#F59E0B' : '#0F172A',
                          borderRadius: 4,
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#64748B', marginTop: 2 }}>
                      <span>Financial Loss: {formatCurrency(Number(rc.total_financial_loss_usd || 0), financialStats?.currency || 'INR')}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="panel" style={{ padding: '16px 20px' }}>
            <div style={{ marginBottom: 12 }}>
              <span className="panel-title">Root-Cause Mitigation Playbooks</span>
              <div style={{ fontSize: 11, color: '#64748B' }}>Automated standard operating remediation procedures</div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {dynamicPlaybooks.length === 0 ? (
                <div style={{ padding: '30px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12 }}>
                  No active mitigation playbooks required — no root causes recorded in database.
                </div>
              ) : (
                dynamicPlaybooks.map((pb, idx) => (
                  <div key={idx} style={{ padding: '12px 14px', borderRadius: 8, background: pb.bg, border: `1px solid ${pb.border}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, color: pb.color }}>
                      <span>{pb.code}: {pb.name}</span>
                      <span>{pb.risk}</span>
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: 11, color: pb.color, lineHeight: 1.4, opacity: 0.9 }}>
                      {pb.desc}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. TAB 4: FILTERED OPERATIONAL INTELLIGENCE REPORT (Sleek Compact Filter + DIRECT FULL-HEIGHT TABLE) */}
      {activeTab === 'report' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Sleek Compact Filter Bar (Takes only 44px of height so the table is immediately in view!) */}
          <div className="panel" style={{ padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              {/* Left: Quick search & essential filters */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                <div style={{ position: 'relative', width: 240 }}>
                  <Search size={13} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                  <input
                    type="text"
                    placeholder="Search by ref, carrier, title..."
                    value={searchQuery}
                    onChange={(e) => { setSearchQuery(e.target.value); setReportPage(1); }}
                    style={{
                      width: '100%',
                      padding: '5px 8px 5px 28px',
                      borderRadius: 6,
                      border: '1px solid #CBD5E1',
                      fontSize: 11.5,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <select
                  value={selectedSeverity}
                  onChange={(e) => { setSelectedSeverity(e.target.value); setReportPage(1); }}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 11.5, background: '#FFFFFF', fontWeight: 600 }}
                >
                  <option value="ALL">All Severities</option>
                  <option value="CRITICAL">Critical</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>

                <select
                  value={selectedSlaStatus}
                  onChange={(e) => { setSelectedSlaStatus(e.target.value); setReportPage(1); }}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 11.5, background: '#FFFFFF', fontWeight: 600 }}
                >
                  <option value="ALL">All SLA Statuses</option>
                  <option value="WITHIN_SLA">Within SLA</option>
                  <option value="BREACHED">Breached SLA</option>
                </select>

                <select
                  value={selectedCarrier}
                  onChange={(e) => { setSelectedCarrier(e.target.value); setReportPage(1); }}
                  style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 11.5, background: '#FFFFFF', fontWeight: 600 }}
                >
                  <option value="ALL">All Carriers ({carriers.length})</option>
                  {carriers.map((c) => (
                    <option key={c.carrier_code} value={c.carrier_code}>
                      {c.carrier_code} - {c.carrier_name}
                    </option>
                  ))}
                </select>

                {/* More filters drawer toggle */}
                <button
                  onClick={() => setShowFiltersDrawer(!showFiltersDrawer)}
                  style={{
                    padding: '5px 9px',
                    borderRadius: 6,
                    border: '1px solid #CBD5E1',
                    background: showFiltersDrawer ? '#EFF6FF' : '#FFFFFF',
                    color: showFiltersDrawer ? '#0F172A' : '#475569',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Filter size={12} />
                  <span>More Filters</span>
                  {showFiltersDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>

                {activeFiltersCount > 0 && (
                  <button
                    onClick={resetAllFilters}
                    style={{ fontSize: 10.5, fontWeight: 700, color: '#EA341F', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    Reset ({activeFiltersCount})
                  </button>
                )}
              </div>

              {/* Right: Quick results summary & CSV Export */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 11, color: '#64748B' }}>
                  Showing <strong style={{ color: '#0F172A' }}>{filteredExceptions.length}</strong> matched exceptions
                </span>
                <button
                  onClick={handleExportCsv}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#334155',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Download size={12} />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Expandable Advanced Filters Drawer */}
            {showFiltersDrawer && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, paddingTop: 8, borderTop: '1px solid #F1F5F9' }}>
                <div>
                  <label style={{ display: 'block', fontSize: 10, fontWeight: 700, color: '#64748B', marginBottom: 2 }}>
                    DISRUPTION CATEGORY
                  </label>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 11, background: '#FFFFFF' }}
                  >
                    <option value="ALL">All Categories</option>
                    {rootCauses.map((rc) => (
                      <option key={rc.exception_type} value={rc.exception_type}>
                        {rc.exception_type.replace(/_/g, ' ')} ({rc.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 10, fontWeight: 700, color: '#64748B', marginBottom: 2 }}>
                    TIME HORIZON
                  </label>
                  <select
                    value={timeHorizon}
                    onChange={(e) => setTimeHorizon(e.target.value)}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 11, background: '#FFFFFF' }}
                  >
                    <option value="today">Today (Live 24h)</option>
                    <option value="7d">Last 7 Days</option>
                    <option value="30d">Last 30 Days (Standard)</option>
                    <option value="90d">Last Quarter (90 Days)</option>
                    <option value="ytd">Year to Date (YTD)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Report Table Panel (Directly Prominent, Horizontally Scrollable & Full Row Visibility) */}
          <div className="panel" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div
              className="table-responsive table-scroll-container"
              style={{ width: '100%', overflowX: 'auto' }}
            >
              <table style={{ width: '100%', minWidth: 1040, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#64748B', textAlign: 'left', fontSize: 11, whiteSpace: 'nowrap' }}>
                    <th style={{ padding: '11px 14px' }}>Consignment</th>
                    <th style={{ padding: '11px 12px' }}>Carrier</th>
                    <th style={{ padding: '11px 14px' }}>Category / Description</th>
                    <th style={{ padding: '11px 12px' }}>Severity</th>
                    <th style={{ padding: '11px 12px' }}>Transit Corridor</th>
                    <th style={{ padding: '11px 12px' }}>Order # / Mode</th>
                    <th style={{ padding: '11px 12px' }}>SLA Status</th>
                    <th style={{ padding: '11px 14px', textAlign: 'right' }}>Logged Time</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedExceptions.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: '40px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                        No exception records found in database matching the active filter criteria.
                      </td>
                    </tr>
                  ) : (
                    paginatedExceptions.map((ex, idx) => {
                      const isCritical = (ex.severity || '').toUpperCase() === 'CRITICAL';
                      const isHigh = (ex.severity || '').toUpperCase() === 'HIGH';
                      const isBreached = ex.is_sla_breached || ex.sla_breached || ex.status === 'BREACHED';
                      const ref = ex.shipment?.external_reference || ex.tracking_number || (ex.id ? `EX-${ex.id.substring(0, 8)}` : `EX-N/A`);
                      const carrierCode = ex.shipment?.carrier_code || ex.carrier_code || '-';
                      const orderNum = ex.shipment?.order_number || '-';
                      const mode = ex.shipment?.transport_mode || '-';
                      const origin = ex.shipment?.origin_city;
                      const dest = ex.shipment?.destination_city;
                      const corridor = origin && dest ? `${origin} → ${dest}` : origin ? `From ${origin}` : dest ? `To ${dest}` : 'Unassigned';

                      return (
                        <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '11px 14px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}>
                            <div>{ref}</div>
                            <span style={{ fontSize: 9.5, color: '#64748B', fontWeight: 500, fontFamily: 'monospace' }}>
                              UUID: {ex.id ? ex.id.substring(0, 8) : 'N/A'}
                            </span>
                          </td>
                          <td style={{ padding: '11px 12px', color: '#0F172A', fontWeight: 700, whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                            {carrierCode}
                          </td>
                          <td style={{ padding: '11px 14px', color: '#334155', minWidth: 200, maxWidth: 270 }}>
                            <div style={{ fontWeight: 600, color: '#0F172A', lineHeight: 1.35 }}>{ex.title || ex.exception_type}</div>
                            <div style={{ fontSize: 10.5, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                              {ex.description || 'Monitored deviation'}
                            </div>
                          </td>
                          <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '3px 8px',
                                borderRadius: 5,
                                fontSize: 10,
                                fontWeight: 800,
                                whiteSpace: 'nowrap',
                                background: isCritical ? '#FEE2E2' : isHigh ? '#FEF3C7' : '#EFF6FF',
                                color: isCritical ? '#DC2626' : isHigh ? '#B45309' : '#1D4ED8',
                              }}
                            >
                              {ex.severity || 'MEDIUM'}
                            </span>
                          </td>
                          <td style={{ padding: '11px 12px', color: '#1E293B', fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {corridor}
                          </td>
                          <td style={{ padding: '11px 12px', color: '#475569', whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: 600 }}>{orderNum}</div>
                            <span style={{ fontSize: 10, color: '#94A3B8' }}>{mode}</span>
                          </td>
                          <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '3px 8px',
                                borderRadius: 5,
                                fontSize: 10.5,
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                                background: isBreached ? '#FEE2E2' : '#DCFCE7',
                                color: isBreached ? '#991B1B' : '#166534',
                              }}
                            >
                              {isBreached ? 'Breached SLA' : ex.status === 'RESOLVED' ? 'Resolved' : 'Within SLA'}
                            </span>
                          </td>
                          <td style={{ padding: '11px 14px', color: '#64748B', fontSize: 11, whiteSpace: 'nowrap', textAlign: 'right' }}>
                            {ex.created_at ? new Date(ex.created_at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Report Pagination Controls */}
            {filteredExceptions.length > itemsPerPage && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 16px',
                  borderTop: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                }}
              >
                <div style={{ fontSize: 11.5, color: '#64748B' }}>
                  Showing {(reportPage - 1) * itemsPerPage + 1} to {Math.min(reportPage * itemsPerPage, filteredExceptions.length)} of {filteredExceptions.length} records
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    disabled={reportPage === 1}
                    onClick={() => setReportPage((p) => Math.max(1, p - 1))}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 5,
                      border: '1px solid #CBD5E1',
                      background: reportPage === 1 ? '#F1F5F9' : '#FFFFFF',
                      color: reportPage === 1 ? '#94A3B8' : '#334155',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: reportPage === 1 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Previous
                  </button>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0F172A', padding: '0 4px' }}>
                    {reportPage} / {totalReportPages}
                  </span>
                  <button
                    disabled={reportPage >= totalReportPages}
                    onClick={() => setReportPage((p) => Math.min(totalReportPages, p + 1))}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 5,
                      border: '1px solid #CBD5E1',
                      background: reportPage >= totalReportPages ? '#F1F5F9' : '#FFFFFF',
                      color: reportPage >= totalReportPages ? '#94A3B8' : '#334155',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: reportPage >= totalReportPages ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. PRINTABLE EXECUTIVE SUMMARY MODAL */}
      {isPrintModalOpen && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 12,
              width: '100%',
              maxWidth: 780,
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              border: '1px solid #E2E8F0',
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #0F172A', paddingBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0F172A' }}>
                  TransitIQ Operational Intelligence &amp; Analytics Report
                </h3>
                <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                  Generated on {new Date().toLocaleString()} • Authorized by Operations Control Tower
                </div>
              </div>
              <button
                onClick={() => setIsPrintModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: 8, fontSize: 11, color: '#475569' }}>
              <strong>Applied Filters:</strong> Period: <strong>{activePeriodRange.label}</strong> | Carrier: <strong>{selectedCarrier}</strong> | Severity: <strong>{selectedSeverity}</strong> | SLA: <strong>{selectedSlaStatus}</strong>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: 12 }}>
              <div style={{ border: '1px solid #E2E8F0', padding: '10px 12px', borderRadius: 8 }}>
                <div style={{ fontSize: 10, color: '#64748B' }}>Total Exposure</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#EA341F' }}>{totalExposureFormatted}</div>
              </div>
              <div style={{ border: '1px solid #E2E8F0', padding: '10px 12px', borderRadius: 8 }}>
                <div style={{ fontSize: 10, color: '#64748B' }}>Cargo Spoilage</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#D97706' }}>{cargoDamageFormatted}</div>
              </div>
              <div style={{ border: '1px solid #E2E8F0', padding: '10px 12px', borderRadius: 8 }}>
                <div style={{ fontSize: 10, color: '#64748B' }}>SLA Compliance</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#166534' }}>{complianceRate}</div>
              </div>
              <div style={{ border: '1px solid #E2E8F0', padding: '10px 12px', borderRadius: 8 }}>
                <div style={{ fontSize: 10, color: '#64748B' }}>Avg Resolution</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>{avgResolutionHours}</div>
              </div>
            </div>

            <div dangerouslySetInnerHTML={{ __html: reportChartsHtml }} />

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>
                Disruption Records ({filteredExceptions.length})
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                <thead>
                  <tr style={{ background: '#F1F5F9', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '6px 8px' }}>Tracking # / Ref</th>
                    <th style={{ padding: '6px 8px' }}>Carrier</th>
                    <th style={{ padding: '6px 8px' }}>Category</th>
                    <th style={{ padding: '6px 8px' }}>Severity</th>
                    <th style={{ padding: '6px 8px' }}>SLA Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExceptions.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '12px 8px', textAlign: 'center', color: '#64748B' }}>
                        No disruption records match the active period and filters.
                      </td>
                    </tr>
                  ) : filteredExceptions.map((ex, i) => (
                    <tr key={ex.id || i} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '6px 8px', fontWeight: 600 }}>{ex.shipment?.tracking_number || ex.shipment?.external_reference || ex.tracking_number || `EX-${i + 1001}`}</td>
                      <td style={{ padding: '6px 8px' }}>{ex.shipment?.carrier_code || ex.carrier_code || 'N/A'}</td>
                      <td style={{ padding: '6px 8px' }}>{ex.title || ex.exception_type}</td>
                      <td style={{ padding: '6px 8px', fontWeight: 700 }}>{ex.severity || 'HIGH'}</td>
                      <td style={{ padding: '6px 8px', color: ex.is_sla_breached ? '#EA341F' : '#166534', fontWeight: 700 }}>
                        {ex.is_sla_breached ? 'Breached' : 'Within SLA'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, borderTop: '1px solid #E2E8F0', paddingTop: 14 }}>
              <button
                onClick={() => setIsPrintModalOpen(false)}
                style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
              >
                Close
              </button>
              <button
                onClick={() => {
                  const rowsHtml = filteredExceptions.map((ex, i) => `
                    <tr>
                      <td>${ex.shipment?.tracking_number || ex.shipment?.external_reference || ex.tracking_number || `EX-${i + 1001}`}</td>
                      <td>${ex.shipment?.carrier_code || ex.carrier_code || 'N/A'}</td>
                      <td>${String(ex.title || ex.exception_type || '').replace(/</g, '&lt;')}</td>
                      <td><strong>${ex.severity || 'HIGH'}</strong></td>
                      <td style="color:${ex.is_sla_breached ? '#DC2626' : '#166534'};font-weight:700;">${ex.is_sla_breached ? 'Breached' : 'Within SLA'}</td>
                    </tr>`).join('');
                  const win = window.open('', '_blank', 'width=960,height=720');
                  if (!win) { window.print(); return; }
                  win.document.write(`<!doctype html><html><head><title>TransitIQ Operational Intelligence Report</title>
                    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400..800&display=swap" />
                    <style>
                      body { font-family: "Geist", sans-serif; padding: 28px; color: #0F172A; }
                      h1 { font-size: 18px; margin: 0 0 4px; }
                      .meta { font-size: 11px; color: #64748B; margin-bottom: 14px; border-bottom: 2px solid #0F172A; padding-bottom: 10px; }
                      .filters { background: #F8FAFC; padding: 8px 12px; border-radius: 6px; font-size: 11px; color: #475569; margin-bottom: 14px; }
                      .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
                      .kpi { border: 1px solid #E2E8F0; border-radius: 6px; padding: 10px; }
                      .kpi-label { font-size: 10px; color: #64748B; text-transform: uppercase; }
                      .kpi-val { font-size: 15px; font-weight: 800; margin-top: 2px; }
                      table { width: 100%; border-collapse: collapse; font-size: 11px; }
                      th { background: #F1F5F9; text-align: left; padding: 7px 8px; border-bottom: 1px solid #CBD5E1; }
                      td { padding: 6px 8px; border-bottom: 1px solid #E2E8F0; }
                      @media print { body { padding: 12px; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
                    </style></head><body>
                    <h1>TransitIQ Operational Intelligence &amp; Analytics Report</h1>
                    <div class="meta">Generated on ${new Date().toLocaleString()} &bull; Authorized by Operations Control Tower</div>
                    <div class="filters"><strong>Applied Filters:</strong> Period: <strong>${activePeriodRange.label}</strong> | Carrier: <strong>${selectedCarrier}</strong> | Severity: <strong>${selectedSeverity}</strong> | SLA: <strong>${selectedSlaStatus}</strong></div>
                    <div class="kpis">
                      <div class="kpi"><div class="kpi-label">Total Exposure</div><div class="kpi-val" style="color:#EA341F">${totalExposureFormatted}</div></div>
                      <div class="kpi"><div class="kpi-label">Cargo Spoilage</div><div class="kpi-val" style="color:#D97706">${cargoDamageFormatted}</div></div>
                      <div class="kpi"><div class="kpi-label">SLA Compliance</div><div class="kpi-val" style="color:#166534">${complianceRate}</div></div>
                      <div class="kpi"><div class="kpi-label">Avg Resolution</div><div class="kpi-val">${avgResolutionHours}</div></div>
                    </div>
                    ${reportChartsHtml}
                    <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Disruption Records (${filteredExceptions.length})</div>
                    <table><thead><tr><th>Tracking # / Ref</th><th>Carrier</th><th>Category</th><th>Severity</th><th>SLA Status</th></tr></thead>
                    <tbody>${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748B;">No records found</td></tr>'}</tbody></table>
                    </body></html>`);
                  win.document.close();
                  win.focus();
                  setTimeout(() => { win.print(); }, 250);
                }}
                style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
              >
                <Printer size={13} />
                <span>Print Document</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
