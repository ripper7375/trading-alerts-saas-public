//+------------------------------------------------------------------+
//|                          Objects Copier_6Sources_1Dest_v2_29.mq5 |
//|               Copies drawing objects from up to 6 Source charts  |
//|               (A, B, C, D, E, F) to 1 Destination chart          |
//+------------------------------------------------------------------+
#property copyright "Copyright 2026"
#property link      ""
#property version   "2.29"
#property description "Copies drawing objects from up to 6 Source charts (A..F) to 1 Destination chart - v2.29"
#property script_show_inputs

#define SOURCE_COUNT 6

//--- 1. Chart IDs Input Group
input group "=== 1. Chart IDs (Set 0 to auto-list all open charts) ==="
input long ChartA_Source_1_ID        = 0; // [A] Source 1 Chart ID (0 = skip)
input long ChartB_Source_2_ID        = 0; // [B] Source 2 Chart ID (0 = skip)
input long ChartC_Source_3_ID        = 0; // [C] Source 3 Chart ID (0 = skip)
input long ChartD_Source_4_ID        = 0; // [D] Source 4 Chart ID (0 = skip)
input long ChartE_Source_5_ID        = 0; // [E] Source 5 Chart ID (0 = skip)
input long ChartF_Source_6_ID        = 0; // [F] Source 6 Chart ID (0 = skip)
input long ChartDest_Destination_ID  = 0; // [Dest] Destination Chart ID (0 = Current Chart)

//--- 2. Synchronization Settings
input group "=== 2. Synchronization Settings ==="
input bool CleanDestinationFirst     = true;      // Clear objects on destination before copying?
input bool AddSourcePrefix           = true;      // Add Prefix to avoid object name conflicts?
input string Prefix_ChartA           = "A_";      // Prefix for Source [A] objects
input string Prefix_ChartB           = "B_";      // Prefix for Source [B] objects
input string Prefix_ChartC           = "C_";      // Prefix for Source [C] objects
input string Prefix_ChartD           = "D_";      // Prefix for Source [D] objects
input string Prefix_ChartE           = "E_";      // Prefix for Source [E] objects
input string Prefix_ChartF           = "F_";      // Prefix for Source [F] objects
input bool EnsureVisibleAllPeriods   = true;      // Ensure copied objects visible on all periods
input bool LabelChartRolesOnScreen   = true;      // Display role labels on chart screens

//--- 3. Object Filter Options
input group "=== 3. Object Filter Options ==="
input bool OnlyCopyUserDrawings     = false;     // Only copy user drawings (skip indicator-drawn lines)
input bool MakeSelectableOnDest     = true;      // Make all copied objects selectable (clickable & deletable)
input string IgnoreNameContains     = "";        // Ignore objects whose name contains this text (optional)
input bool CopyChannels             = true;      // Copy Equidistant Channels
input bool CopyRectangles           = true;      // Copy Rectangles
input bool CopyFibonacci            = true;      // Copy Fibonacci Tools
input bool CopyOtherObjects         = true;      // Copy Other Drawing Objects

//+------------------------------------------------------------------+
//| Script program start function                                    |
//+------------------------------------------------------------------+
void OnStart()
{
   long sourceIDs[SOURCE_COUNT];
   sourceIDs[0] = ChartA_Source_1_ID;
   sourceIDs[1] = ChartB_Source_2_ID;
   sourceIDs[2] = ChartC_Source_3_ID;
   sourceIDs[3] = ChartD_Source_4_ID;
   sourceIDs[4] = ChartE_Source_5_ID;
   sourceIDs[5] = ChartF_Source_6_ID;

   string sourcePrefixes[SOURCE_COUNT];
   sourcePrefixes[0] = Prefix_ChartA;
   sourcePrefixes[1] = Prefix_ChartB;
   sourcePrefixes[2] = Prefix_ChartC;
   sourcePrefixes[3] = Prefix_ChartD;
   sourcePrefixes[4] = Prefix_ChartE;
   sourcePrefixes[5] = Prefix_ChartF;

   string sourceLetters[SOURCE_COUNT] = {"A", "B", "C", "D", "E", "F"};

   bool isValidSource[SOURCE_COUNT];
   bool hasSource      = false;
   bool anySourcePos   = false;
   bool allSourcesZero = true;

   // Check validity of each specified Source Chart ID
   for(int i = 0; i < SOURCE_COUNT; i++)
   {
      isValidSource[i] = IsChartValid(sourceIDs[i]);
      if(sourceIDs[i] != 0)
         allSourcesZero = false;
      if(sourceIDs[i] > 0)
         anySourcePos = true;
      if(isValidSource[i])
         hasSource = true;
   }

   // Determine Destination Chart ID:
   // If specified > 0, use it. If 0 and at least one source is given, default to current chart.
   long destID = ChartDest_Destination_ID;
   if(destID == 0 && anySourcePos)
   {
      destID = ChartID();
   }
   bool isValidDest = IsChartValid(destID);

   // Check if any explicitly entered ID is invalid or duplicates the destination chart
   bool hasInvalidChart   = false;
   bool hasSameSourceDest = false;
   for(int i = 0; i < SOURCE_COUNT; i++)
   {
      if(sourceIDs[i] != 0 && !isValidSource[i])
      {
         Print(">>> Error: Source Chart [", sourceLetters[i], "] ID (", sourceIDs[i], ") is invalid or chart is closed.");
         hasInvalidChart = true;
      }
      if(isValidSource[i] && isValidDest && sourceIDs[i] == destID)
      {
         Print(">>> Error: Source Chart [", sourceLetters[i], "] ID (", sourceIDs[i], ") cannot be the same as Destination Chart ID (", destID, ").");
         hasSameSourceDest = true;
      }
   }
   if(ChartDest_Destination_ID != 0 && !isValidDest)
   {
      Print(">>> Error: Destination Chart ID (", ChartDest_Destination_ID, ") is invalid or chart is closed.");
      hasInvalidChart = true;
   }

   bool hasDestination = isValidDest;

   // If all IDs are 0, this is the auto-discovery mode
   bool isAutoDiscoverMode = (allSourcesZero && ChartDest_Destination_ID == 0);

   if(isAutoDiscoverMode || hasInvalidChart || hasSameSourceDest || !hasSource || !hasDestination)
   {
      Print("====================================================================");
      if(isAutoDiscoverMode)
      {
         Print(">>> [Objects Copier 6 Sources -> 1 Dest] Chart ID Auto-Discovery Mode <<<");
      }
      else
      {
         Print(">>> [Objects Copier 6 Sources -> 1 Dest] MISSING OR INVALID CHART IDs! <<<");
         if(!hasSource)
            Print("- At least one Source chart ([A], [B], [C], [D], [E], or [F]) must be specified and valid.");
         if(!hasDestination)
            Print("- Destination chart ([Dest]) must be specified and valid.");
         if(hasSameSourceDest)
            Print("- Source chart IDs must be different from the Destination chart ID.");
      }
      Print("Displaying Chart IDs directly on each chart screen and in log below:");
      Print("--------------------------------------------------------------------");
      PrintAndTagOpenCharts();
      Print("====================================================================");

      string alertMsg;
      if(isAutoDiscoverMode)
      {
         alertMsg = "Chart IDs Auto-Discovery:\nLook at the top-left corner of each chart on your screen to see its Chart ID,\nor check the 'Experts' tab in Toolbox.";
      }
      else
      {
         alertMsg = "Chart IDs incomplete or invalid!\n";
         if(!hasSource)         alertMsg += "- At least one Source ([A]-[F]) required.\n";
         if(!hasDestination)    alertMsg += "- Destination chart required.\n";
         if(hasInvalidChart)   alertMsg += "- One or more entered Chart IDs could not be found.\n";
         if(hasSameSourceDest) alertMsg += "- A Source Chart ID cannot match the Destination Chart ID.\n";
         alertMsg += "Check chart top-left corners or 'Experts' tab for IDs.";
      }
      Alert(alertMsg);
      return;
   }

   // Label assigned roles on screen if enabled
   if(LabelChartRolesOnScreen)
   {
      for(int i = 0; i < SOURCE_COUNT; i++)
      {
         if(isValidSource[i])
            TagChartRole(sourceIDs[i], StringFormat("[%s] Source %d", sourceLetters[i], i + 1));
      }
      if(isValidDest)
         TagChartRole(destID, "[Dest] Destination");
   }

   Print("====================================================================");
   Print("[Objects Copier 6 Sources -> 1 Dest] Starting synchronization...");
   for(int i = 0; i < SOURCE_COUNT; i++)
   {
      if(isValidSource[i])
      {
         Print("Source ", i + 1, " [", sourceLetters[i], "] : ID ", sourceIDs[i],
               " (", ChartSymbol(sourceIDs[i]), " ", EnumToString(ChartPeriod(sourceIDs[i])), ")");
      }
   }
   if(isValidDest)
      Print("Destination  : ID ", destID, " (", ChartSymbol(destID), " ", EnumToString(ChartPeriod(destID)), ")");

   // Step 1: Clean Destination Chart if requested
   if(CleanDestinationFirst && isValidDest)
   {
      int del = DeleteAllDrawingObjects(destID);
      Print("Cleared existing objects -> Destination: ", del, " objects");
   }

   // Step 2: Copy from all active sources to the single Destination
   int totalCopied = 0;
   string summaryParts = "";
   for(int i = 0; i < SOURCE_COUNT; i++)
   {
      string prefix = AddSourcePrefix ? sourcePrefixes[i] : "";
      int copied = isValidSource[i] ? CopyDrawingObjects(sourceIDs[i], destID, prefix) : 0;
      totalCopied += copied;

      if(i > 0)
         summaryParts += " + ";
      summaryParts += StringFormat("%d from [%s]", copied, sourceLetters[i]);
   }

   ChartRedraw(destID);
   Print(StringFormat(">> Synced to Destination: %s = Total %d objects", summaryParts, totalCopied));

   Print("[Objects Copier 6 Sources -> 1 Dest] Sync completed successfully!");
   Print("====================================================================");
}

//+------------------------------------------------------------------+
//| Check if a chart ID is currently valid                           |
//+------------------------------------------------------------------+
bool IsChartValid(long chartId)
{
   if(chartId <= 0)
      return false;

   string sym = ChartSymbol(chartId);
   return (sym != "" && sym != NULL);
}

//+------------------------------------------------------------------+
//| Print open charts and show their IDs directly on chart screens   |
//+------------------------------------------------------------------+
void PrintAndTagOpenCharts()
{
   long chart = ChartFirst();
   int count = 0;

   while(chart >= 0)
   {
      count++;
      string sym = ChartSymbol(chart);
      string tf  = EnumToString(ChartPeriod(chart));

      // 1. Print to Experts log
      Print(StringFormat("#%d | Chart ID: %I64d | Symbol: %-10s | Timeframe: %s",
            count, chart, sym, tf));

      // 2. Put visual text comment on the top-left of each chart screen
      string commentText = StringFormat(">>> Chart ID: %I64d <<<\nSymbol: %s | TF: %s\n(Check Script Inputs to assign this Chart ID)",
                                        chart, sym, tf);
      ChartSetString(chart, CHART_COMMENT, commentText);
      ChartRedraw(chart);

      chart = ChartNext(chart);
   }

   if(count == 0)
   {
      Print("No open charts found.");
   }
}

//+------------------------------------------------------------------+
//| Tag a chart screen with its assigned role name                   |
//+------------------------------------------------------------------+
void TagChartRole(long chart, string roleName)
{
   if(chart <= 0) return;
   string currentComment = StringFormat("=== %s ===\nChart ID: %I64d | %s %s",
                                        roleName, chart, ChartSymbol(chart), EnumToString(ChartPeriod(chart)));
   ChartSetString(chart, CHART_COMMENT, currentComment);
   ChartRedraw(chart);
}

//+------------------------------------------------------------------+
//| Delete all matching drawing objects from a chart                 |
//+------------------------------------------------------------------+
int DeleteAllDrawingObjects(long chart)
{
   if(chart <= 0)
      return 0;

   int deleted = 0;
   int total = ObjectsTotal(chart);

   for(int i = total - 1; i >= 0; i--)
   {
      string objName = ObjectName(chart, i);
      ENUM_OBJECT objType = (ENUM_OBJECT)ObjectGetInteger(chart, objName, OBJPROP_TYPE);

      if(IsAllowedObjectType(objType))
      {
         if(ObjectDelete(chart, objName))
            deleted++;
      }
   }

   return deleted;
}

//+------------------------------------------------------------------+
//| Check if object type is allowed by user settings                 |
//+------------------------------------------------------------------+
bool IsAllowedObjectType(ENUM_OBJECT objType)
{
   // Always copy standard lines
   if(objType == OBJ_TREND || objType == OBJ_HLINE || objType == OBJ_VLINE)
      return true;

   // Channels
   if(CopyChannels && objType == OBJ_CHANNEL)
      return true;

   // Rectangles
   if(CopyRectangles && objType == OBJ_RECTANGLE)
      return true;

   // Fibonacci tools
   if(CopyFibonacci && (objType == OBJ_FIBO || objType == OBJ_FIBOTIMES ||
                        objType == OBJ_FIBOARC || objType == OBJ_FIBOFAN ||
                        objType == OBJ_FIBOCHANNEL || objType == OBJ_EXPANSION))
      return true;

   // Other drawing objects
   if(CopyOtherObjects && (objType == OBJ_TRIANGLE || objType == OBJ_ELLIPSE ||
                           objType == OBJ_ARROWED_LINE || objType == OBJ_CYCLES ||
                           objType == OBJ_GANNLINE || objType == OBJ_GANNFAN ||
                           objType == OBJ_GANNGRID || objType == OBJ_PITCHFORK ||
                           objType == OBJ_STDDEVCHANNEL || objType == OBJ_REGRESSION ||
                           objType == OBJ_TEXT))
      return true;

   return false;
}

//+------------------------------------------------------------------+
//| Filter which objects should be copied from source                |
//+------------------------------------------------------------------+
bool ShouldCopyObject(long chart, string objName)
{
   ENUM_OBJECT objType = (ENUM_OBJECT)ObjectGetInteger(chart, objName, OBJPROP_TYPE);

   // 1. Check object type
   if(!IsAllowedObjectType(objType))
      return false;

   // 2. Check if name contains ignore keyword
   if(IgnoreNameContains != "" && StringFind(objName, IgnoreNameContains) >= 0)
   {
      Print("-> Skipped object (Matches Ignore Keyword): ", objName);
      return false;
   }

   // 3. Filter out indicator objects if OnlyCopyUserDrawings is enabled
   if(OnlyCopyUserDrawings)
   {
      bool isSelectable = (bool)ObjectGetInteger(chart, objName, OBJPROP_SELECTABLE);
      if(!isSelectable)
      {
         Print("-> Skipped indicator object (Unselectable): ", objName, " [Type: ", EnumToString(objType), "]");
         return false; // Skip indicator objects that are locked / unselectable
      }
   }

   return true;
}

//+------------------------------------------------------------------+
//| Copy drawing objects from source to destination chart            |
//+------------------------------------------------------------------+
int CopyDrawingObjects(long srcChart, long dstChart, string prefix)
{
   if(srcChart <= 0 || dstChart <= 0)
      return 0;

   int total = ObjectsTotal(srcChart);
   int copied = 0;

   for(int i = 0; i < total; i++)
   {
      string srcName = ObjectName(srcChart, i);
      ENUM_OBJECT objType = (ENUM_OBJECT)ObjectGetInteger(srcChart, srcName, OBJPROP_TYPE);

      if(ShouldCopyObject(srcChart, srcName))
      {
         string dstName = (prefix != "") ? (prefix + srcName) : srcName;

         // Delete target object first if it already exists
         ObjectDelete(dstChart, dstName);

         if(ObjectCreate(dstChart, dstName, objType, 0, 0, 0))
         {
            CopyObjectProperties(srcChart, srcName, dstChart, dstName, objType);
            copied++;
         }
      }
   }

   return copied;
}

//+------------------------------------------------------------------+
//| Copy all properties and anchor points of an object               |
//+------------------------------------------------------------------+
void CopyObjectProperties(long srcChart, string srcName, long dstChart, string dstName, ENUM_OBJECT objType)
{
   // Copy appearance properties
   ObjectSetInteger(dstChart, dstName, OBJPROP_COLOR,
                    ObjectGetInteger(srcChart, srcName, OBJPROP_COLOR));
   ObjectSetInteger(dstChart, dstName, OBJPROP_STYLE,
                    ObjectGetInteger(srcChart, srcName, OBJPROP_STYLE));
   ObjectSetInteger(dstChart, dstName, OBJPROP_WIDTH,
                    ObjectGetInteger(srcChart, srcName, OBJPROP_WIDTH));
   ObjectSetInteger(dstChart, dstName, OBJPROP_BACK,
                    ObjectGetInteger(srcChart, srcName, OBJPROP_BACK));

   // Selectable & Hidden properties
   if(MakeSelectableOnDest)
   {
      // Force selectable so the user can easily click, move, and press Delete on chart
      ObjectSetInteger(dstChart, dstName, OBJPROP_SELECTABLE, true);
      ObjectSetInteger(dstChart, dstName, OBJPROP_SELECTED, false);
      ObjectSetInteger(dstChart, dstName, OBJPROP_HIDDEN, false);
   }
   else
   {
      ObjectSetInteger(dstChart, dstName, OBJPROP_SELECTABLE,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_SELECTABLE));
      ObjectSetInteger(dstChart, dstName, OBJPROP_SELECTED,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_SELECTED));
      ObjectSetInteger(dstChart, dstName, OBJPROP_HIDDEN,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_HIDDEN));
   }

   // Visibility on timeframes
   if(EnsureVisibleAllPeriods)
   {
      ObjectSetInteger(dstChart, dstName, OBJPROP_TIMEFRAMES, OBJ_ALL_PERIODS);
   }
   else
   {
      ObjectSetInteger(dstChart, dstName, OBJPROP_TIMEFRAMES,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_TIMEFRAMES));
   }

   // Copy ray properties (for trend lines and channels)
   if(objType == OBJ_TREND || objType == OBJ_CHANNEL)
   {
      ObjectSetInteger(dstChart, dstName, OBJPROP_RAY_RIGHT,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_RAY_RIGHT));
      ObjectSetInteger(dstChart, dstName, OBJPROP_RAY_LEFT,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_RAY_LEFT));
   }

   // Copy fill property (for rectangles, triangles, ellipses, channels)
   if(objType == OBJ_RECTANGLE || objType == OBJ_TRIANGLE ||
      objType == OBJ_ELLIPSE || objType == OBJ_CHANNEL)
   {
      ObjectSetInteger(dstChart, dstName, OBJPROP_FILL,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_FILL));
   }

   // Copy text properties (for text objects)
   if(objType == OBJ_TEXT)
   {
      string font = ObjectGetString(srcChart, srcName, OBJPROP_FONT);
      if(font != "")
         ObjectSetString(dstChart, dstName, OBJPROP_FONT, font);
      ObjectSetInteger(dstChart, dstName, OBJPROP_FONTSIZE,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_FONTSIZE));
      ObjectSetInteger(dstChart, dstName, OBJPROP_ANCHOR,
                      ObjectGetInteger(srcChart, srcName, OBJPROP_ANCHOR));
   }

   // Copy Fibonacci levels
   if(objType == OBJ_FIBO || objType == OBJ_FIBOTIMES || objType == OBJ_FIBOARC ||
      objType == OBJ_FIBOFAN || objType == OBJ_FIBOCHANNEL || objType == OBJ_EXPANSION)
   {
      int levels = (int)ObjectGetInteger(srcChart, srcName, OBJPROP_LEVELS);
      ObjectSetInteger(dstChart, dstName, OBJPROP_LEVELS, levels);

      for(int j = 0; j < levels; j++)
      {
         double value = ObjectGetDouble(srcChart, srcName, OBJPROP_LEVELVALUE, j);
         string levelDesc = ObjectGetString(srcChart, srcName, OBJPROP_LEVELTEXT, j);
         color clr = (color)ObjectGetInteger(srcChart, srcName, OBJPROP_LEVELCOLOR, j);
         ENUM_LINE_STYLE style = (ENUM_LINE_STYLE)ObjectGetInteger(srcChart, srcName, OBJPROP_LEVELSTYLE, j);
         int width = (int)ObjectGetInteger(srcChart, srcName, OBJPROP_LEVELWIDTH, j);

         ObjectSetDouble(dstChart, dstName, OBJPROP_LEVELVALUE, j, value);
         ObjectSetString(dstChart, dstName, OBJPROP_LEVELTEXT, j, levelDesc);
         ObjectSetInteger(dstChart, dstName, OBJPROP_LEVELCOLOR, j, clr);
         ObjectSetInteger(dstChart, dstName, OBJPROP_LEVELSTYLE, j, style);
         ObjectSetInteger(dstChart, dstName, OBJPROP_LEVELWIDTH, j, width);
      }
   }

   // Copy coordinates - anchor points
   int anchorPoints = GetAnchorPointsCount(objType);
   for(int j = 0; j < anchorPoints; j++)
   {
      datetime time = (datetime)ObjectGetInteger(srcChart, srcName, OBJPROP_TIME, j);
      double price = ObjectGetDouble(srcChart, srcName, OBJPROP_PRICE, j);

      ObjectSetInteger(dstChart, dstName, OBJPROP_TIME, j, time);
      ObjectSetDouble(dstChart, dstName, OBJPROP_PRICE, j, price);
   }

   // Copy text description & tooltip
   string desc = ObjectGetString(srcChart, srcName, OBJPROP_TEXT);
   if(desc != "")
      ObjectSetString(dstChart, dstName, OBJPROP_TEXT, desc);

   string tooltip = ObjectGetString(srcChart, srcName, OBJPROP_TOOLTIP);
   if(tooltip != "")
      ObjectSetString(dstChart, dstName, OBJPROP_TOOLTIP, tooltip);
}

//+------------------------------------------------------------------+
//| Get required anchor points count by object type                  |
//+------------------------------------------------------------------+
int GetAnchorPointsCount(ENUM_OBJECT objType)
{
   switch(objType)
   {
      case OBJ_VLINE:
      case OBJ_HLINE:
      case OBJ_TEXT:
         return 1;

      case OBJ_TREND:
      case OBJ_ARROWED_LINE:
      case OBJ_CYCLES:
         return 2;

      case OBJ_CHANNEL:
      case OBJ_STDDEVCHANNEL:
      case OBJ_REGRESSION:
      case OBJ_RECTANGLE:
      case OBJ_TRIANGLE:
      case OBJ_ELLIPSE:
      case OBJ_FIBO:
      case OBJ_FIBOTIMES:
      case OBJ_FIBOARC:
      case OBJ_FIBOFAN:
      case OBJ_FIBOCHANNEL:
      case OBJ_EXPANSION:
      case OBJ_GANNLINE:
      case OBJ_GANNFAN:
      case OBJ_GANNGRID:
      case OBJ_PITCHFORK:
         return 3;

      default:
         return 2;
   }
}
//+------------------------------------------------------------------+
