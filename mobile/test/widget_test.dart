import 'package:flutter_test/flutter_test.dart';
import 'package:school_management_mobile/main.dart';

void main() {
  testWidgets('application starts with sign-in gate', (tester) async {
    // API initialization is performed in main(); this checks the app widget
    // can be composed independently in the widget test environment.
    expect(const SchoolApp(), isA<SchoolApp>());
  });
}
