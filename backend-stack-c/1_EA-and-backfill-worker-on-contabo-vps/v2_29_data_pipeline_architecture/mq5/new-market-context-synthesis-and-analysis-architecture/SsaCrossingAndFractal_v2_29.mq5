//+------------------------------------------------------------------+
//|                                    SsaCrossingAndFractal_v2_29.mq5 |
//|                                    Copyright 2026, Clemence Benjamin |
//|                                             https://www.mql5.com |
//+------------------------------------------------------------------+
#property copyright "Copyright 2026"
#property link      "https://www.mql5.com"
#property version   "2.29"
#property description "SSA (Close/High/Low), EMA-SSA, Crossing & Fractals (Simplified from 2EDTCentroidRegressionCherryPickA_v2_29)"
#property indicator_chart_window

#property indicator_buffers 9
#property indicator_plots   9

#include <Math/Alglib/alglib.mqh>

#define EXPORT_BUTTON_NAME "SsaCrossingFractal_ExportButton"

//--- Enums
enum ENUM_FRACTAL_BARS {
   BARS_15 = 15, BARS_17 = 17, BARS_19 = 19, BARS_21 = 21,
   BARS_35 = 35, BARS_55 = 55, BARS_75 = 75, BARS_105 = 105, BARS_135 = 135
};
enum ENUM_FRACTAL_BARS_119 {
   BARS_5 = 5, BARS_7 = 7, BARS_9 = 9, BARS_11 = 11,
   BARS_13 = 13, BARS_15_119 = 15, BARS_17_119 = 17, BARS_19_119 = 19
};
enum ENUM_SYMBOL_SIZE {
   SIZE_SMALL = 1, SIZE_NORMAL = 3, SIZE_LARGE = 5
};

//--- INPUT PARAMETERS ---
input string               Sep0 = "===== Main & SSA Settings =====";
input int                  InpSSAMathLookback = 3000;
input int                  SSAWindow         = 30;
input int                  SSARank           = 6;
input int                  SSASignalPeriod   = 3;

input string               Sep1 = "===== Symbol 108 Settings =====";
input ENUM_FRACTAL_BARS    InpFractalBars    = BARS_35;
input ENUM_SYMBOL_SIZE     InpSymbolSize     = SIZE_LARGE;
input int                  InpSymbolOffset   = 0;

input string               Sep2 = "===== Symbol 119 Settings =====";
input bool                 InpShowSymbol119  = true;
input ENUM_FRACTAL_BARS_119 InpFractalBars119 = BARS_13;
input ENUM_SYMBOL_SIZE     InpSymbolSize119  = SIZE_NORMAL;
input int                  InpSymbolOffset119 = 0;

input string               Sep3 = "===== Export & Timer Settings =====";
input string               InpExportFileName = "SsaCrossingAndFractal";
input bool                 InpAutoExport     = true;
input int                  InpExportSecond   = 59;

//--- INDICATOR BUFFERS ---
double ExtSSATrend[];      // 0
double ExtSSASignal[];     // 1
double ExtSSACross[];      // 2
double ExtUpper108[];      // 3
double ExtLower108[];      // 4
double ExtUpper119[];      // 5
double ExtLower119[];      // 6
double ExtSSAHigh[];       // 7
double ExtSSALow[];        // 8

//--- GLOBAL VARIABLES ---
datetime g_time[];
double   g_close[];
int      g_rates_total = 0;

int      ExtSideBars;
int      ExtSideBars119;

//+------------------------------------------------------------------+
//| Initialization                                                   |
//+------------------------------------------------------------------+
int OnInit()
{
   ExtSideBars = ((int)InpFractalBars - 1) / 2;
   ExtSideBars119 = ((int)InpFractalBars119 - 1) / 2;

   SetIndexBuffer(0, ExtSSATrend, INDICATOR_DATA);
   SetIndexBuffer(1, ExtSSASignal, INDICATOR_DATA);
   SetIndexBuffer(2, ExtSSACross, INDICATOR_DATA);
   SetIndexBuffer(3, ExtUpper108, INDICATOR_DATA);
   SetIndexBuffer(4, ExtLower108, INDICATOR_DATA);
   SetIndexBuffer(5, ExtUpper119, INDICATOR_DATA);
   SetIndexBuffer(6, ExtLower119, INDICATOR_DATA);
   SetIndexBuffer(7, ExtSSAHigh, INDICATOR_DATA);
   SetIndexBuffer(8, ExtSSALow, INDICATOR_DATA);

   PlotIndexSetInteger(0, PLOT_DRAW_TYPE, DRAW_LINE);
   PlotIndexSetInteger(0, PLOT_LINE_COLOR, clrMagenta);
   PlotIndexSetInteger(0, PLOT_LINE_WIDTH, 2);
   PlotIndexSetString(0, PLOT_LABEL, "SSA Trend");

   PlotIndexSetInteger(1, PLOT_DRAW_TYPE, DRAW_LINE);
   PlotIndexSetInteger(1, PLOT_LINE_COLOR, clrBlue);
   PlotIndexSetInteger(1, PLOT_LINE_STYLE, STYLE_DASH);
   PlotIndexSetInteger(1, PLOT_LINE_WIDTH, 2);
   PlotIndexSetString(1, PLOT_LABEL, "EMA-SSA Signal");

   PlotIndexSetInteger(2, PLOT_DRAW_TYPE, DRAW_ARROW);
   PlotIndexSetInteger(2, PLOT_ARROW, 171);
   PlotIndexSetInteger(2, PLOT_LINE_COLOR, clrBlack);
   PlotIndexSetInteger(2, PLOT_LINE_WIDTH, 2);
   PlotIndexSetString(2, PLOT_LABEL, "SSA Crossing");

   PlotIndexSetInteger(3, PLOT_DRAW_TYPE, DRAW_ARROW);
   PlotIndexSetInteger(3, PLOT_ARROW, 108);
   PlotIndexSetInteger(3, PLOT_LINE_COLOR, clrRed);
   PlotIndexSetInteger(3, PLOT_LINE_WIDTH, (int)InpSymbolSize);
   PlotIndexSetInteger(3, PLOT_ARROW_SHIFT, -InpSymbolOffset);
   PlotIndexSetString(3, PLOT_LABEL, "Fractal 108 High");

   PlotIndexSetInteger(4, PLOT_DRAW_TYPE, DRAW_ARROW);
   PlotIndexSetInteger(4, PLOT_ARROW, 108);
   PlotIndexSetInteger(4, PLOT_LINE_COLOR, clrLimeGreen);
   PlotIndexSetInteger(4, PLOT_LINE_WIDTH, (int)InpSymbolSize);
   PlotIndexSetInteger(4, PLOT_ARROW_SHIFT, InpSymbolOffset);
   PlotIndexSetString(4, PLOT_LABEL, "Fractal 108 Low");

   PlotIndexSetInteger(5, PLOT_DRAW_TYPE, InpShowSymbol119 ? DRAW_ARROW : DRAW_NONE);
   PlotIndexSetInteger(5, PLOT_ARROW, 119);
   PlotIndexSetInteger(5, PLOT_LINE_COLOR, clrRed);
   PlotIndexSetInteger(5, PLOT_LINE_WIDTH, (int)InpSymbolSize119);
   PlotIndexSetInteger(5, PLOT_ARROW_SHIFT, -InpSymbolOffset119);
   PlotIndexSetString(5, PLOT_LABEL, "Fractal 119 High");

   PlotIndexSetInteger(6, PLOT_DRAW_TYPE, InpShowSymbol119 ? DRAW_ARROW : DRAW_NONE);
   PlotIndexSetInteger(6, PLOT_ARROW, 119);
   PlotIndexSetInteger(6, PLOT_LINE_COLOR, clrLimeGreen);
   PlotIndexSetInteger(6, PLOT_LINE_WIDTH, (int)InpSymbolSize119);
   PlotIndexSetInteger(6, PLOT_ARROW_SHIFT, InpSymbolOffset119);
   PlotIndexSetString(6, PLOT_LABEL, "Fractal 119 Low");

   PlotIndexSetInteger(7, PLOT_DRAW_TYPE, DRAW_LINE);
   PlotIndexSetInteger(7, PLOT_LINE_COLOR, clrRed);
   PlotIndexSetInteger(7, PLOT_LINE_WIDTH, 2);
   PlotIndexSetString(7, PLOT_LABEL, "SSA High");

   PlotIndexSetInteger(8, PLOT_DRAW_TYPE, DRAW_LINE);
   PlotIndexSetInteger(8, PLOT_LINE_COLOR, clrGreen);
   PlotIndexSetInteger(8, PLOT_LINE_WIDTH, 2);
   PlotIndexSetString(8, PLOT_LABEL, "SSA Low");

   for(int i = 0; i < 9; i++) PlotIndexSetDouble(i, PLOT_EMPTY_VALUE, EMPTY_VALUE);

   IndicatorSetString(INDICATOR_SHORTNAME, "SsaCrossingAndFractal v2.29");
   CreateExportButton();

   if(InpAutoExport) EventSetTimer(1);

   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
//| Deinitialization                                                 |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   ObjectDelete(0, EXPORT_BUTTON_NAME);
   if(InpAutoExport) EventKillTimer();
   ChartRedraw(0);
}

//+------------------------------------------------------------------+
//| Timer Event for Auto Export                                      |
//+------------------------------------------------------------------+
void OnTimer()
{
   if(!InpAutoExport) return;
   MqlDateTime time_struct;
   TimeToStruct(TimeLocal(), time_struct);
   static int last_trigger_min = -1;
   if(time_struct.min != last_trigger_min) {
      last_trigger_min = time_struct.min;
      if(g_rates_total > 0) {
         ExportData(true);
      }
   }
}

//+------------------------------------------------------------------+
//| Helpers                                                          |
//+------------------------------------------------------------------+
string TimeframeToString(ENUM_TIMEFRAMES timeframe)
{
   switch(timeframe) {
      case PERIOD_M1:  return "M1"; case PERIOD_M2:  return "M2"; case PERIOD_M3:  return "M3";
      case PERIOD_M4:  return "M4"; case PERIOD_M5:  return "M5"; case PERIOD_M6:  return "M6";
      case PERIOD_M10: return "M10"; case PERIOD_M12: return "M12"; case PERIOD_M15: return "M15";
      case PERIOD_M20: return "M20"; case PERIOD_M30: return "M30"; case PERIOD_H1:  return "H1";
      case PERIOD_H2:  return "H2"; case PERIOD_H3:  return "H3"; case PERIOD_H4:  return "H4";
      case PERIOD_H6:  return "H6"; case PERIOD_H8:  return "H8"; case PERIOD_H12: return "H12";
      case PERIOD_D1:  return "D1"; case PERIOD_W1:  return "W1"; case PERIOD_MN1: return "MN1";
      default: { string s = EnumToString(timeframe); StringReplace(s, "PERIOD_", ""); return s; }
   }
}

void CreateExportButton()
{
   if(ObjectFind(0, EXPORT_BUTTON_NAME) >= 0) ObjectDelete(0, EXPORT_BUTTON_NAME);
   ObjectCreate(0, EXPORT_BUTTON_NAME, OBJ_BUTTON, 0, 0, 0);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_XDISTANCE, 20);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_YDISTANCE, 100);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_XSIZE, 160);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_YSIZE, 30);
   ObjectSetString(0, EXPORT_BUTTON_NAME, OBJPROP_TEXT, "SSA-Frac");
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_COLOR, clrWhite);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_BGCOLOR, clrDarkBlue);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_CORNER, CORNER_LEFT_LOWER);
   ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_SELECTABLE, false);
   ChartRedraw(0);
}

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
{
   if(id == CHARTEVENT_OBJECT_CLICK && sparam == EXPORT_BUTTON_NAME) {
      ObjectSetInteger(0, EXPORT_BUTTON_NAME, OBJPROP_STATE, false);
      ExportData(false);
   }
}

bool IsUpperFractal(const double &h[], int index, int side_bars, int rates_total)
{
   if(index < side_bars || index >= rates_total - side_bars) return false;
   double center = h[index];
   for(int i = 1; i <= side_bars; i++) {
      if(center <= h[index - i]) return false;
      if(center < h[index + i]) return false;
   }
   return true;
}

bool IsLowerFractal(const double &l[], int index, int side_bars, int rates_total)
{
   if(index < side_bars || index >= rates_total - side_bars) return false;
   double center = l[index];
   for(int i = 1; i <= side_bars; i++) {
      if(center >= l[index - i]) return false;
      if(center > l[index + i]) return false;
   }
   return true;
}

bool ComputeSSA(const double &price[], int start_idx, int len, int update_start, int count, double &out_buf[])
{
   vector<double> vecPrice(len);
   for(int i = 0; i < len; i++) vecPrice[i] = price[start_idx + i];

   CSSAModel ssa;
   CAlglib::SSACreate(ssa);
   CRowDouble row(vecPrice);
   CAlglib::SSAAddSequence(ssa, row);
   CAlglib::SSASetAlgoTopKRealtime(ssa, SSARank);
   CAlglib::SSASetWindow(ssa, SSAWindow);

   CRowDouble trend, noise;
   CAlglib::SSAAnalyzeLast(ssa, count, trend, noise);
   if(trend.Size() != count) return false;

   for(int i = 0; i < count; i++) {
      out_buf[update_start + i] = trend[i];
   }
   return true;
}

//+------------------------------------------------------------------+
//| Export SSA (Close/High/Low), EMA-SSA, Crossing & Fractals to TSV |
//+------------------------------------------------------------------+
bool ExportData(bool silent = false)
{
   if(g_rates_total <= 0) return false;
   string symbol = _Symbol;
   string tf_str = TimeframeToString(_Period);

   string clean_symbol = symbol;
   int dot_pos = StringFind(clean_symbol, ".");
   if(dot_pos > 0) clean_symbol = StringSubstr(clean_symbol, 0, dot_pos);

   // Broker->UTC offset rounded to whole hours (see CherryPickA fix 2026-09-09)
   long _srv_off = (long)TimeTradeServer() - (long)TimeGMT();
   datetime gmt_offset = (datetime)((long)MathRound(_srv_off / 3600.0) * 3600);

   string data_filename = StringFormat("%s_%s_%s.txt", InpExportFileName, clean_symbol, tf_str);
   int fh_data = FileOpen(data_filename, FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(fh_data == INVALID_HANDLE) {
      if(!silent) Print("ERROR: Failed to open data file for writing: ", data_filename);
      return false;
   }

   FileWrite(fh_data, "timestamp\tsymbol\ttimeframe\tclose\thoriz_high_map\thoriz_low_map\tssa\tema_ssa\tcrossing\tssa_high\tssa_low");

   int start_idx = g_rates_total - InpSSAMathLookback;
   if(start_idx < 0) start_idx = 0;

   for(int i = start_idx; i < g_rates_total; i++) {
      string line = IntegerToString((long)(g_time[i] - gmt_offset)) + "\t";
      line += symbol + "\t" + tf_str + "\t";
      line += DoubleToString(g_close[i], _Digits) + "\t";
      line += (ExtUpper108[i] == EMPTY_VALUE || ExtUpper108[i] == 0.0) ? "\t" : DoubleToString(ExtUpper108[i], 5) + "\t";
      line += (ExtLower108[i] == EMPTY_VALUE || ExtLower108[i] == 0.0) ? "\t" : DoubleToString(ExtLower108[i], 5) + "\t";
      line += (ExtSSATrend[i] == EMPTY_VALUE || ExtSSATrend[i] == 0.0) ? "\t" : DoubleToString(ExtSSATrend[i], 8) + "\t";
      line += (ExtSSASignal[i] == EMPTY_VALUE || ExtSSASignal[i] == 0.0) ? "\t" : DoubleToString(ExtSSASignal[i], 8) + "\t";
      line += (ExtSSACross[i] != EMPTY_VALUE && ExtSSACross[i] != 0.0) ? "1\t" : "0\t";
      line += (ExtSSAHigh[i] == EMPTY_VALUE || ExtSSAHigh[i] == 0.0) ? "\t" : DoubleToString(ExtSSAHigh[i], 8) + "\t";
      line += (ExtSSALow[i] == EMPTY_VALUE || ExtSSALow[i] == 0.0) ? "" : DoubleToString(ExtSSALow[i], 8);
      FileWrite(fh_data, line);
   }

   FileClose(fh_data);

   if(!silent) Print("Export complete to: ", data_filename);
   return true;
}

//+------------------------------------------------------------------+
//| Main Calculation loop                                            |
//+------------------------------------------------------------------+
int OnCalculate(const int rates_total,
                const int prev_calculated,
                const datetime &time[],
                const double &open[],
                const double &high[],
                const double &low[],
                const double &close[],
                const long &tick_volume[],
                const long &volume[],
                const int &spread[])
{
   int min_bars = MathMax(MathMax((int)InpFractalBars, (int)InpFractalBars119), SSAWindow) * 2;
   if(rates_total < min_bars) return(0);

   ArraySetAsSeries(time, false);
   ArraySetAsSeries(close, false);
   ArraySetAsSeries(high, false);
   ArraySetAsSeries(low, false);

   if(ArraySize(g_time) < rates_total) {
      ArrayResize(g_time, rates_total);
      ArrayResize(g_close, rates_total);
   }
   int copy_start = (prev_calculated > 0) ? prev_calculated - 1 : 0;
   for(int j = copy_start; j < rates_total; j++) {
      g_time[j] = time[j];
      g_close[j] = close[j];
   }
   g_rates_total = rates_total;

   int startIdx = (rates_total > InpSSAMathLookback) ? rates_total - InpSSAMathLookback : 0;
   int len = rates_total - startIdx;
   if(prev_calculated == 0) {
      ArrayInitialize(ExtSSATrend, EMPTY_VALUE);
      ArrayInitialize(ExtSSASignal, EMPTY_VALUE);
      ArrayInitialize(ExtSSACross, EMPTY_VALUE);
      ArrayInitialize(ExtUpper108, EMPTY_VALUE);
      ArrayInitialize(ExtLower108, EMPTY_VALUE);
      ArrayInitialize(ExtUpper119, EMPTY_VALUE);
      ArrayInitialize(ExtLower119, EMPTY_VALUE);
      ArrayInitialize(ExtSSAHigh, EMPTY_VALUE);
      ArrayInitialize(ExtSSALow, EMPTY_VALUE);
   } else if(rates_total > prev_calculated) {
      for(int j = prev_calculated; j < rates_total; j++) {
         ExtSSATrend[j] = EMPTY_VALUE;
         ExtSSASignal[j] = EMPTY_VALUE;
         ExtSSACross[j] = EMPTY_VALUE;
         ExtSSAHigh[j] = EMPTY_VALUE;
         ExtSSALow[j] = EMPTY_VALUE;
      }
   }

   int update_start = (prev_calculated == 0) ? startIdx : MathMax(startIdx, prev_calculated - 1);
   int count = rates_total - update_start;

   if(ComputeSSA(close, startIdx, len, update_start, count, ExtSSATrend)) {
      double alpha = 2.0 / (SSASignalPeriod + 1.0);
      for(int i = 0; i < count; i++) {
         int idx = update_start + i;
         if(idx == startIdx || ExtSSATrend[idx - 1] == EMPTY_VALUE || ExtSSASignal[idx - 1] == EMPTY_VALUE) {
            ExtSSASignal[idx] = ExtSSATrend[idx];
            ExtSSACross[idx] = EMPTY_VALUE;
         } else {
            ExtSSASignal[idx] = alpha * ExtSSATrend[idx] + (1.0 - alpha) * ExtSSASignal[idx - 1];
            bool crossUp = (ExtSSATrend[idx] > ExtSSASignal[idx]) && (ExtSSATrend[idx - 1] <= ExtSSASignal[idx - 1]);
            bool crossDown = (ExtSSATrend[idx] < ExtSSASignal[idx]) && (ExtSSATrend[idx - 1] >= ExtSSASignal[idx - 1]);
            ExtSSACross[idx] = (crossUp || crossDown) ? ExtSSATrend[idx] : EMPTY_VALUE;
         }
      }
   }

   ComputeSSA(high, startIdx, len, update_start, count, ExtSSAHigh);
   ComputeSSA(low, startIdx, len, update_start, count, ExtSSALow);

   int f_start = (prev_calculated == 0) ? ExtSideBars : MathMax(ExtSideBars, prev_calculated - 1 - ExtSideBars);
   for(int i = f_start; i < rates_total; i++) {
      ExtUpper108[i] = EMPTY_VALUE;
      ExtLower108[i] = EMPTY_VALUE;
      if(IsUpperFractal(high, i, ExtSideBars, rates_total)) ExtUpper108[i] = high[i];
      if(IsLowerFractal(low, i, ExtSideBars, rates_total))  ExtLower108[i] = low[i];
   }

   if(InpShowSymbol119) {
      int f_start_119 = (prev_calculated == 0) ? ExtSideBars119 : MathMax(ExtSideBars119, prev_calculated - 1 - ExtSideBars119);
      for(int i = f_start_119; i < rates_total; i++) {
         ExtUpper119[i] = EMPTY_VALUE;
         ExtLower119[i] = EMPTY_VALUE;
         if(IsUpperFractal(high, i, ExtSideBars119, rates_total)) ExtUpper119[i] = high[i];
         if(IsLowerFractal(low, i, ExtSideBars119, rates_total))  ExtLower119[i] = low[i];
      }
   } else if(prev_calculated > 0) {
      for(int i = MathMax(0, prev_calculated - 1); i < rates_total; i++) {
         ExtUpper119[i] = EMPTY_VALUE;
         ExtLower119[i] = EMPTY_VALUE;
      }
   }

   return(rates_total);
}
//+------------------------------------------------------------------+
